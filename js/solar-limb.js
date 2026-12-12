import * as THREE from 'three';

// A small, mipmapped noise volume in the solar frame. As the eye moves the
// same structures rotate with the star, with no polar seam or sprite facing.
export function activityField() {
    const size = 32;
    const bytes = new Uint8Array(size ** 3 * 4);
    let seed = 7431;
    for (let i = 0; i < bytes.length; i++) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        bytes[i] = seed >>> 24;
    }
    const field = new THREE.Data3DTexture(bytes, size, size, size);
    field.format = THREE.RGBAFormat;
    field.wrapS = field.wrapT = field.wrapR = THREE.RepeatWrapping;
    field.generateMipmaps = true;
    field.minFilter = THREE.LinearMipmapLinearFilter;
    field.magFilter = THREE.LinearFilter;
    field.needsUpdate = true;
    return field;
}

// Evaluate the streamers at the closest point on the line of sight. The
// opaque disk depth-tests the far shell, including from inside the corona.
export function addCorona(sun, uniforms) {
    const radius = sun.geometry.parameters.radius;
    const material = new THREE.ShaderMaterial({
        uniforms: { ...uniforms, radius: { value: radius } },
        side: THREE.BackSide, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `
            uniform float radius;
            varying vec3 eye, local;
            void main(){
                mat3 basis = mat3(modelViewMatrix);
                eye = -(modelViewMatrix[3].xyz*basis)/(radius*dot(basis[0],basis[0]));
                local = position/radius;
                gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
            }`,
        fragmentShader: `
            uniform highp sampler3D plasma;
            uniform float phase, pulse;
            uniform int lens;
            varying vec3 eye, local;
            vec3 field(vec3 p){ return texture(plasma,p).xyz-.5; }
            void main(){
                vec3 ray=normalize(local-eye);
                vec3 foot=cross(ray,cross(eye,ray));
                float r=length(foot);
                vec3 n=foot/max(.01,r);
                float h=max(0.,r-1.);
                float t=pulse+phase;
                float reach=lens==2 ? 1. : .36;
                // Curvature and opening of the field become stronger with height.
                vec3 q=n;
                q.y*=1.+.33*h;
                q=normalize(q+.058*field(n*.107)*h);
                vec3 broad=field(q*.19+.007*sin(t));
                vec3 bend=q+.023*broad+.006*field(q*.72)+.002*sin(28.*q.yzx+t-h*6.);
                float plume=field(bend*.46).x;
                float rays=field(bend*1.63).y+.56*field(bend*4.75).r;
                float threads=field(bend*10.8).b;
                float belt=1.-.68*smoothstep(.42,.98,abs(n.y));
                float stream=max(.06,.57+1.5*broad.y+plume+.52*rays+.24*threads)*belt;
                float decay=exp(-h*(3.4/reach)/(1.+.96*stream));
                float halo=stream*decay+.14*exp(-h*3.2);
                float fringe=exp(-h*max(12.,43.-34.*rays-31.*threads));
                float edge=exp(-h*145.);
                vec3 color;
                if(lens==2){
                    color=vec3(.61,.82,1.)*(.78*halo+.37*fringe+.19*edge);
                }else if(lens==1){
                    color=vec3(.035,.55,.62)*halo+vec3(.14,.81,.82)*fringe*.61+vec3(.63,.98,1.)*edge*.53;
                }else{
                    color=vec3(.57,.155,.028)*halo+vec3(.86,.23,.023)*fringe+vec3(1.,.55,.095)*edge;
                }
                // Values above are display-space light contributions for the additive pass.
                gl_FragColor=vec4(color,(1.-smoothstep(1.35,1.95,h))*smoothstep(.985,1.0,r));
            }`,
    });
    const shell = new THREE.Mesh(new THREE.SphereGeometry(radius * 3, 64, 40), material);
    shell.raycast = () => {};
    sun.add(shell);
    return shell;
}
