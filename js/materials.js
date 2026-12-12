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

// The east-west UV scale contracts towards the poles. Trace along the same
// direction for the cloud's illuminated edge and the shadow on the ground.
const cloudProjection = `
    vec2 toSunUV(vec3 l, vec3 t, vec3 b) {
        return vec2(dot(l, t) / max(0.22, sin(mapUv.y * 3.141593)), 2. * dot(l, b));
    }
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
        fragmentShader: surfaceInputs + cloudProjection + `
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
                float day = smoothstep(-0.065, 0.11, mu);
                float landLight = max(0., dot(reliefNormal, l));
                vec3 albedo = texture2D(dayTexture, mapUv).rgb;
                // Limit ocean reflection on snow and sea ice within the shoreline mask.
                float water = terrain.b * (1. - smoothstep(0.16, 0.46, max(albedo.r, albedo.g)));
                albedo *= mix(vec3(1.), vec3(0.36, 0.74, 0.82), water);
                float edge = 1. - clamp(dot(n, v), 0., 1.);
                float airMass = edge * edge;
                vec3 halfVector = (l + v) * inversesqrt(max(0.00001, dot(l + v, l + v)));
                float spec = clamp(dot(n, halfVector), 0., 1.);
                float glint = (0.085 * pow(spec, 24.) + 0.53 * pow(spec, 174.))
                    * (1. + 1.5 * airMass) * water * smoothstep(0., 0.2, mu);
                vec2 shadowUv = mapUv + vec2(cloudShift, 0.)
                    + toSunUV(l, t, b) * (0.00064 / max(0.12, mu));
                float shadow = texture2D(cloudMap, shadowUv).r;
                vec3 sunlight = mix(vec3(1.0, 0.59, 0.34), vec3(1., 0.995, 0.98), smoothstep(-0.03, 0.23, mu));
                vec3 light = albedo * vec3(0.007, 0.012, 0.022);
                light += albedo * sunlight * day * (0.21 + 1.15 * sqrt(landLight));
                light += sunlight * vec3(1., 0.95, 0.82) * glint;
                light *= 1. - 0.55 * shadow * day;
                vec3 city = texture2D(nightTexture, mapUv).rgb;
                float lamps = max(city.r - 0.006, 0.);
                light += (city * vec3(0.8, 0.67, 0.64) + vec3(0.88, 0.46, 0.15) * lamps)
                    * (1. - smoothstep(-0.18, 0.045, mu));
                float twilight = exp(-abs(mu + 0.025) * 16.);
                float sky = smoothstep(-0.18, 0.42, mu);
                light *= 1. - 0.49 * airMass * sky;
                light += vec3(0.026, 0.14, 0.42) * sky * (0.03 + airMass);
                light += vec3(0.16, 0.38, 0.59) * pow(edge, 10.) * sky;
                light += vec3(0.32, 0.095, 0.016) * twilight * (0.048 + airMass);
                gl_FragColor = vec4(light, 1.);
                #include <colorspace_fragment>
            }
        `,
    });
    const cloud = new THREE.ShaderMaterial({
        uniforms: common, vertexShader: surfaceVertex, transparent: true, depthWrite: false,
        fragmentShader: surfaceInputs + cloudProjection + `
            uniform sampler2D cloudMap;
            uniform float cloudShift;
            void main() {
                vec2 uvCloud = mapUv + vec2(cloudShift, 0.);
                float cloud = texture2D(cloudMap, uvCloud).r;
                vec3 n = normalize(radial);
                float mu = dot(n, sunDirection);
                vec3 t = normalize(east);
                vec2 towardLight = toSunUV(sunDirection, t, normalize(cross(n, t)));
                float upstream = texture2D(cloudMap, uvCloud + towardLight * (0.00053 / max(0.2, mu))).r;
                float relief = clamp(0.94 + 0.72 * (cloud - upstream), 0.63, 1.15);
                // Elevated cloud tops catch sunlight slightly before the surface.
                float day = smoothstep(-0.095, 0.14, mu);
                float silver = pow(1. - clamp(dot(n, normalize(cameraPosition - worldPoint)), 0., 1.), 3.);
                vec3 tint = mix(vec3(1., 0.47, 0.22), vec3(0.9, 0.96, 1.), smoothstep(-0.055, 0.18, mu));
                vec3 shade = vec3(0.0035, 0.006, 0.014);
                shade += tint * day * relief * (0.41 + 0.67 * sqrt(max(mu, 0.)));
                shade += vec3(0.17, 0.26, 0.35) * silver * day;
                shade += vec3(0.22, 0.057, 0.01) * exp(-15. * abs(mu + 0.012));
                gl_FragColor = vec4(shade, smoothstep(0.025, 0.89, cloud) * mix(0.62, 0.89, day));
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
                vec3 v = normalize(cameraPosition - worldPoint);
                // Illuminate the closest point on the viewing ray, not the back of the shell.
                vec3 tangent = n - dot(n, v) * v;
                float distanceToRay = max(length(tangent), 0.0001);
                float altitude = max(1.035 * distanceToRay - 1., 0.);
                float mu = dot(tangent, sunDirection) / distanceToRay;
                float density = (0.58 * exp(-altitude * 285.) + 0.42 * exp(-altitude * 82.))
                    * (1. - smoothstep(0.023, 0.035, altitude));
                vec3 blue = mix(vec3(0.25, 0.62, 1.), vec3(0.032, 0.22, 0.96), smoothstep(0., 0.012, altitude));
                vec3 scattering = mix(vec3(1., 0.25, 0.042), blue, smoothstep(-0.10, 0.2, mu + 3. * altitude));
                float day = smoothstep(-0.19, 0.27, mu);
                gl_FragColor = vec4(scattering, density * (0.022 + 0.82 * day));
                #include <colorspace_fragment>
            }
        `,
    });
    return { surface, cloud, air };
}

export function createMoonMaterial(albedo, normals, height) {
    // The solar disc is deliberately close in this model. Use parallel rays
    // for the phase so that a 90° elongation lights half of the visible Moon.
    const sky = new THREE.Color(0, 0, 0);
    const material = new THREE.ShaderMaterial({
        uniforms: {
            albedoMap: { value: albedo }, slopeMap: { value: normals }, heightMap: { value: height },
            sunDirection: { value: new THREE.Vector3(1, 0, 0) }, skyLight: { value: sky },
        },
        vertexShader: `
            uniform sampler2D heightMap;
            varying vec2 mapUv;
            varying vec3 worldPoint, radial, east;
            void main() {
                // The central meridian of the lunar map faces local +X.
                mapUv = uv;
                float longitude = (uv.x - 0.5) * 6.2831853;
                east = mat3(modelMatrix) * vec3(-sin(longitude), 0., -cos(longitude));
                radial = mat3(modelMatrix) * normal;
                float relief = (texture2D(heightMap, uv).r - 0.5) * (22000. / 1737400.);
                vec4 p = modelMatrix * vec4(position * (1. + relief), 1.);
                worldPoint = p.xyz;
                gl_Position = projectionMatrix * viewMatrix * p;
            }
        `,
        fragmentShader: surfaceInputs + `
            uniform sampler2D albedoMap, slopeMap;
            uniform vec3 skyLight;
            void main() {
                vec3 n = normalize(radial);
                vec3 v = normalize(cameraPosition - worldPoint);
                vec3 t = normalize(east);
                vec3 b = normalize(cross(n, t));
                vec3 slope = texture2D(slopeMap, mapUv).rgb * 2. - 1.;
                vec3 terrain = normalize(n * slope.z + 1.35 * (slope.x * t + slope.y * b));
                float mu = dot(n, sunDirection);
                float horizon = smoothstep(-0.006, 0.006, mu);
                float incidence = max(dot(terrain, sunDirection), 0.);
                // Lommel-Seeliger and Lambert terms keep the maria legible
                // at full moon while crater rims stand out at grazing angles.
                float ls = incidence / (incidence + max(dot(terrain, v), 0.) + 0.035);
                float diffuse = horizon * (1.18 * ls + 0.49 * incidence);
                float earthshine = 0.5 - 0.5 * dot(v, sunDirection);
                vec3 indirect = vec3(0.004) + vec3(0.014, 0.022, 0.037) * earthshine;
                vec3 rock = texture2D(albedoMap, mapUv).rgb;
                gl_FragColor = vec4(rock * (indirect + diffuse) + skyLight, 1.);
                #include <colorspace_fragment>
            }
        `,
    });
    // The existing view switch resets this atmospheric contribution on exit.
    material.emissive = sky;
    return material;
}

export function createPhotosphere(texture) {
    return new THREE.ShaderMaterial({
        uniforms: { grains: {value: texture} }, vertexShader: surfaceVertex,
        fragmentShader: surfaceInputs + `
            uniform sampler2D grains;
            uniform highp sampler3D plasma;
            uniform float pulse;
            void main() {
                float lon = (mapUv.x - .25)*6.2831853;
                float lat = (mapUv.y - .5)*3.14159265;
                vec3 p = vec3(cos(lon)*cos(lat), sin(lat), sin(lon)*cos(lat));
                vec3 drift = .008*vec3(cos(pulse),sin(pulse),cos(pulse+1.));
                vec3 flow = texture(plasma,p*.26+drift).rgb - .5;
                float hot = texture(plasma,p*.82+flow*.092+drift).r - .5;
                float cells = texture2D(grains, mapUv).r + .5*hot + .27*flow.x;
                float mu = clamp(dot(normalize(cameraPosition - worldPoint), normalize(radial)), 0., 1.);
                float limb = 0.43 + 0.57 * pow(mu, 0.73);
                vec3 color = mix(vec3(.82,.12,.012),vec3(1.46,.88,.28),smoothstep(.21,.78,cells));
                color += vec3(.24,.29,.27)*smoothstep(.65,1.,cells);
                gl_FragColor = vec4(color*limb+vec3(.26,.042,.0)*exp(-18.*mu), 1.);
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
