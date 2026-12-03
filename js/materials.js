// Surface, clouds and near-space limb share one solar direction, in world coordinates.
import * as THREE from 'three';

function vertex(displace = false) {
    return `
    ${displace ? "uniform sampler2D reliefMap;" : ""}
    varying vec2 mapUv;
    varying vec3 worldPoint;
    varying vec3 radial;
    varying vec3 east;
    void main() {
        // In this globe's coordinate system Greenwich faces +Z.
        mapUv = vec2(uv.x + 0.25, uv.y);
        float radiusScale = 1.0;
        ${displace ? "radiusScale += max(texture2D(reliefMap, mapUv).a - 0.15, 0.) * (9000. / (0.85 * 6371000.));" : ""}
        vec4 p = modelMatrix * vec4(position * radiusScale, 1.0);
        worldPoint = p.xyz;
        radial = mat3(modelMatrix) * normal;
        vec3 tangent = vec3(cos((uv.x - 0.25) * 6.2831853), 0., -sin((uv.x - 0.25) * 6.2831853));
        east = mat3(modelMatrix) * tangent;
        gl_Position = projectionMatrix * viewMatrix * p;
    }
`;
}
const surfaceVertex = vertex();
const surfaceInputs = `
    varying vec2 mapUv;
    varying vec3 worldPoint;
    varying vec3 radial;
    varying vec3 east;
    uniform vec3 sunDirection;
`;

export function createEarthMaterials(day, night, clouds, relief) {
    const sunlight = { value: new THREE.Vector3(-1, 0, 0) };
    const wind = { value: 0 };
    const common = {
        sunDirection: sunlight, cloudShift: wind, cloudMap: { value: clouds },
    };
    const surface = new THREE.ShaderMaterial({
        uniforms: {...common, dayTexture: { value: day }, nightTexture: { value: night }, reliefMap: { value: relief }},
        vertexShader: vertex(true),
        fragmentShader: surfaceInputs + `
            uniform sampler2D dayTexture, nightTexture, reliefMap, cloudMap;
            uniform float cloudShift;
            void main() {
                vec3 n = normalize(radial);
                vec3 l = normalize(sunDirection);
                vec3 v = normalize(cameraPosition - worldPoint);
                vec3 t = normalize(east);
                vec3 b = normalize(cross(n, t));
                vec3 terrain = texture2D(reliefMap, mapUv).rgb;
                vec2 slopes = (terrain.rg * 2. - 1.) * 0.8;
                vec3 reliefNormal = normalize(n + slopes.x * t + slopes.y * b);
                float mu = dot(n, l);
                float day = smoothstep(-0.085, 0.12, mu);
                float landLight = max(0., dot(reliefNormal, l));
                vec3 albedo = texture2D(dayTexture, mapUv).rgb;
                // Limit ocean reflection on snow and sea ice within the shoreline mask.
                float water = terrain.b * (1. - smoothstep(0.16, 0.46, max(albedo.r, albedo.g)));
                vec3 halfVector = normalize(l + v);
                float glint = (0.11 * pow(max(dot(n, halfVector), 0.), 23.)
                    + 0.40 * pow(max(dot(n, halfVector), 0.), 150.)) * water * day;
                // Displace the projected cloud shadow along the local solar direction.
                vec2 sunTangent = vec2(dot(l, t) / max(0.25, sin(mapUv.y * 3.141593)), 2. * dot(l, b));
                vec2 shadowUv = mapUv + vec2(cloudShift, 0.) + sunTangent * (0.00078 / max(0.14, mu));
                float shadow = texture2D(cloudMap, shadowUv).r;
                vec3 light = albedo * (0.025 + day * (0.27 + 1.35 * sqrt(landLight)));
                light += vec3(0.83, 0.76, 0.56) * glint;
                light *= 1. - 0.48 * shadow * day;
                vec3 city = texture2D(nightTexture, mapUv).rgb;
                light += city * vec3(1.04, 0.78, 0.49) * (1. - smoothstep(-0.19, 0.055, mu));
                float airMass = pow(1. - clamp(dot(v, n), 0., 1.), 3.8);
                float twilight = exp(-abs(mu + 0.035) * 12.);
                light += vec3(0.03, 0.19, 0.46) * airMass * smoothstep(-0.27, 0.52, mu);
                light += vec3(0.38, 0.082, 0.02) * airMass * twilight * 0.44;
                gl_FragColor = vec4(light, 1.);
                #include <colorspace_fragment>
            }
        `,
    });
    const cloud = new THREE.ShaderMaterial({
        uniforms: common, vertexShader: surfaceVertex, transparent: true, depthWrite: false,
        fragmentShader: surfaceInputs + `
            uniform sampler2D cloudMap;
            uniform float cloudShift;
            void main() {
                float cloud = texture2D(cloudMap, mapUv + vec2(cloudShift, 0.)).r;
                vec3 n = normalize(radial);
                float mu = dot(n, sunDirection);
                float day = smoothstep(-0.11, 0.17, mu);
                float silver = pow(1. - clamp(dot(n, normalize(cameraPosition - worldPoint)), 0., 1.), 3.);
                vec3 shade = mix(vec3(0.0035, 0.0055, 0.012), vec3(0.55, 0.63, 0.72), day);
                shade += vec3(0.45, 0.40, 0.33) * sqrt(max(mu, 0.));
                shade += vec3(0.15, 0.22, 0.31) * silver * day;
                shade += vec3(0.15, 0.044, 0.012) * exp(-12. * abs(mu + 0.015));
                gl_FragColor = vec4(shade, smoothstep(0.05, 0.9, cloud) * 0.87);
                #include <colorspace_fragment>
            }
        `,
    });
    const air = new THREE.ShaderMaterial({
        uniforms: { sunDirection: sunlight }, vertexShader: surfaceVertex,
        side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        fragmentShader: surfaceInputs + `
            void main() {
                vec3 n = normalize(radial);
                float muView = dot(normalize(cameraPosition - worldPoint), n);
                float altitude = 1.035 * sqrt(max(0., 1. - muView * muView)) - 1.;
                float density = exp(-max(altitude, 0.) / 0.0085) * (1. - smoothstep(0.027, 0.035, altitude));
                float mu = dot(n, sunDirection);
                vec3 scattering = mix(vec3(0.73, 0.19, 0.045), vec3(0.18, 0.54, 1.0), smoothstep(-0.13, 0.27, mu));
                gl_FragColor = vec4(scattering, density * (0.025 + 0.64 * smoothstep(-0.29, 0.35, mu)));
                #include <colorspace_fragment>
            }
        `,
    });
    return { surface, cloud, air };
}

export function createPhotosphere(texture) {
    return new THREE.ShaderMaterial({
        uniforms: { grains: {value: texture} }, vertexShader: surfaceVertex,
        fragmentShader: surfaceInputs + `
            uniform sampler2D grains;
            void main() {
                float cells = texture2D(grains, mapUv).r;
                float mu = clamp(dot(normalize(cameraPosition - worldPoint), normalize(radial)), 0., 1.);
                float limb = 0.43 + 0.57 * pow(mu, 0.73);
                vec3 color = mix(vec3(0.62, 0.23, 0.065), vec3(1.42, 1.14, 0.76), smoothstep(0.27, 0.82, cells));
                gl_FragColor = vec4(color * limb, 1.);
                #include <colorspace_fragment>
            }
        `,
    });
}

export function createSkyDome() {
    const material = new THREE.ShaderMaterial({
        uniforms: { localSun: { value: new THREE.Vector3(0, 1, 0) } },
        side: THREE.BackSide, depthWrite: false, transparent: true,
        vertexShader: `varying vec3 direction;
            void main(){direction=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `varying vec3 direction; uniform vec3 localSun;
            void main() {
                vec3 d = normalize(direction);
                float day = smoothstep(-0.15,0.22,localSun.y);
                float dusk = exp(-6.5 * abs(localSun.y + 0.046));
                float horizon = exp(-max(d.y,0.) * 3.8);
                float forward = pow(max(dot(d,localSun),0.),5.);
                vec3 sky = mix(vec3(0.001,0.0018,0.0045),vec3(0.041,0.147,0.34),day);
                sky += horizon * (vec3(0.22,0.30,0.32)*day + vec3(0.06,0.038,0.07)*dusk);
                sky += dusk * horizon * (0.15 + 0.85*forward) * vec3(0.75,0.24,0.055);
                sky += day * forward * vec3(0.17,0.16,0.10);
                gl_FragColor=vec4(sky,0.20 + 0.80*max(day,dusk));
                #include <colorspace_fragment>
            }`,
    });
    return new THREE.Mesh(new THREE.SphereGeometry(1200, 36, 20), material);
}
