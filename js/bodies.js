// 创建天体：太阳、地球（含晨昏线 shader）、月球、轨道、节气标签、城市标记

import * as THREE from 'three';
import {
    STATE,
    ORBIT_RADIUS,
    MOON_ORBIT_RADIUS,
    EARTH_RADIUS,
    AXIAL_TILT_RAD,
    BEIJING_LON_RAD,
    SOLAR_TERMS,
    CITIES,
} from './state.js';

// ---- 经纬度 → 地球局部 3D 坐标 ----
function latLonToVec3(latDeg, lonDeg, r) {
    const lat = latDeg * Math.PI / 180;
    const lon = lonDeg * Math.PI / 180;
    return new THREE.Vector3(
        r * Math.cos(lat) * Math.sin(lon),
        r * Math.sin(lat),
        r * Math.cos(lat) * Math.cos(lon)
    );
}

// ---- 晨昏线 Shader ----
const earthVertexShader = `
    varying vec2 vUv;
    varying vec3 vWorldNormal;
    void main() {
        vUv = uv;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
    }
`;

const earthFragmentShader = `
    uniform sampler2D dayTexture;
    uniform vec3 sunDirection;
    varying vec2 vUv;
    varying vec3 vWorldNormal;
    void main() {
        vec4 dayColor = texture2D(dayTexture, vUv);
        float ndotl = dot(normalize(vWorldNormal), normalize(sunDirection));
        float light = smoothstep(-0.15, 0.2, ndotl);
        vec3 nightColor = vec3(0.015, 0.02, 0.05);
        gl_FragColor = vec4(mix(nightColor, dayColor.rgb, light), 1.0);
    }
`;

// ======== 太阳 ========
export function createSun() {
    const sunGeo = new THREE.SphereGeometry(8, 32, 32);
    const sunMat = new THREE.MeshBasicMaterial({ color: 0xFDB813 });
    STATE.sun = new THREE.Mesh(sunGeo, sunMat);
    STATE.scene.add(STATE.sun);

    // 太阳光晕（Sprite）
    const gc = document.createElement('canvas');
    gc.width = gc.height = 256;
    const gx = gc.getContext('2d');
    const gr = gx.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,230,130,0.5)');
    gr.addColorStop(0.3, 'rgba(255,200,80,0.3)');
    gr.addColorStop(0.6, 'rgba(255,160,40,0.1)');
    gr.addColorStop(1, 'rgba(255,60,0,0)');
    gx.fillStyle = gr;
    gx.fillRect(0, 0, 256, 256);
    const glowTex = new THREE.CanvasTexture(gc);
    glowTex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, transparent: true, opacity: 0.7,
    }));
    sp.scale.set(80, 80, 1);
    STATE.sun.add(sp);
}

// ======== 地球轨道 ========
export function createOrbit() {
    const e = 0.0167;
    const a = ORBIT_RADIUS;
    const points = [];
    for (let i = 0; i <= 128; i++) {
        const theta = (i / 128) * Math.PI * 2;
        const r = a * (1 - e * e) / (1 + e * Math.cos(theta));
        points.push(new THREE.Vector3(Math.cos(theta) * r, 0, -Math.sin(theta) * r));
    }
    const orbitGeo = new THREE.BufferGeometry().setFromPoints(points);
    const orbitMat = new THREE.LineBasicMaterial({ color: 0xFFD700, transparent: true, opacity: 0.6 });
    STATE.scene.add(new THREE.Line(orbitGeo, orbitMat));

    // 黄道面网格
    const grid = new THREE.GridHelper(ORBIT_RADIUS * 3, 30, 0xFFD700, 0xFFD700);
    const mats = Array.isArray(grid.material) ? grid.material : [grid.material];
    mats.forEach(function (m) { m.transparent = true; m.opacity = 0.08; });
    STATE.scene.add(grid);
}

// ======== 地球 ========
export function createEarth() {
    STATE.earthGroup = new THREE.Group();

    // ---- 地球网格（晨昏线 shader）----
    const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 64, 64);
    const texLoader = new THREE.TextureLoader();
    const dayTex = texLoader.load('/earth-sun-seasons/textures/Earth_high.jpg');
    dayTex.colorSpace = THREE.SRGBColorSpace;

    const earthMat = new THREE.ShaderMaterial({
        uniforms: {
            dayTexture: { value: dayTex },
            sunDirection: { value: new THREE.Vector3(-1, 0, 0) },
        },
        vertexShader: earthVertexShader,
        fragmentShader: earthFragmentShader,
    });

    STATE.earth = new THREE.Mesh(earthGeo, earthMat);
    STATE.earthGroup.add(STATE.earth);

    // ---- 自转轴 ----
    const axisLen = 40;
    const axisGeo = new THREE.CylinderGeometry(0.1, 0.1, axisLen * 2, 8);
    const axisMat = new THREE.MeshBasicMaterial({ color: 0xFFFF00, transparent: true, opacity: 0.6 });
    const axisMesh = new THREE.Mesh(axisGeo, axisMat);
    STATE.earth.add(axisMesh);

    // 北极标记
    const np = new THREE.Mesh(
        new THREE.SphereGeometry(0.5, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0x00FF00 })
    );
    np.position.y = axisLen;
    axisMesh.add(np);

    // 南极标记
    const sp = new THREE.Mesh(
        new THREE.SphereGeometry(0.4, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xFF0000 })
    );
    sp.position.y = -axisLen;
    axisMesh.add(sp);

    // ---- 城市标记 + 标签 ----
    const container = document.getElementById('canvas-container');
    CITIES.forEach(function (city) {
        const pos = latLonToVec3(city.lat, city.lon, EARTH_RADIUS + 0.1);
        const marker = new THREE.Mesh(
            new THREE.SphereGeometry(0.08, 8, 8),
            new THREE.MeshBasicMaterial({ color: city.color })
        );
        marker.position.copy(pos);
        STATE.earth.add(marker);

        // HTML 标签
        const label = document.createElement('div');
        label.textContent = city.name;
        label.style.cssText = 'position:absolute;color:rgba(255,255,255,0.8);font-size:11px;pointer-events:none;white-space:nowrap;transform:translate(-50%,-100%);text-shadow:0 0 4px rgba(0,0,0,0.8);';
        container.appendChild(label);

        STATE.cityElements.push({ marker: marker, label: label, localPos: pos });
    });

    // ---- 赤道线 ----
    const eqPts = [];
    for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        eqPts.push(new THREE.Vector3(Math.cos(a) * 15.1, 0, Math.sin(a) * 15.1));
    }
    STATE.earth.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(eqPts),
        new THREE.LineBasicMaterial({ color: 0xFF0000, transparent: true, opacity: 0.5 })
    ));

    // ---- 北回归线 ----
    const tLat = 23.5 * Math.PI / 180;
    const tR = 15.1 * Math.cos(tLat);
    const tY = 15.1 * Math.sin(tLat);
    const tnPts = [];
    for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        tnPts.push(new THREE.Vector3(Math.cos(a) * tR, tY, Math.sin(a) * tR));
    }
    STATE.earth.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(tnPts),
        new THREE.LineBasicMaterial({ color: 0xFFA500, transparent: true, opacity: 0.4 })
    ));

    // ---- 南回归线 ----
    const tsPts = [];
    for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        tsPts.push(new THREE.Vector3(Math.cos(a) * tR, -tY, Math.sin(a) * tR));
    }
    STATE.earth.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(tsPts),
        new THREE.LineBasicMaterial({ color: 0x00BFFF, transparent: true, opacity: 0.4 })
    ));

    // 地轴倾斜
    STATE.earthGroup.rotation.x = AXIAL_TILT_RAD;
    STATE.scene.add(STATE.earthGroup);
}

// ======== 月球 ========
export function createMoon() {
    const moonGeo = new THREE.SphereGeometry(4, 32, 32);
    const texLoader = new THREE.TextureLoader();
    const moonTex = texLoader.load('/earth-sun-seasons/textures/Moon.jpg');
    moonTex.colorSpace = THREE.SRGBColorSpace;
    const moonMat = new THREE.MeshPhongMaterial({ map: moonTex, shininess: 1 });
    STATE.moon = new THREE.Mesh(moonGeo, moonMat);
    STATE.scene.add(STATE.moon);

    // 月球轨道线（在世界坐标，不受地轴倾斜影响）
    const moPts = [];
    for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        moPts.push(new THREE.Vector3(Math.cos(a) * MOON_ORBIT_RADIUS, 0, -Math.sin(a) * MOON_ORBIT_RADIUS));
    }
    STATE.moonOrbitLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(moPts),
        new THREE.LineBasicMaterial({ color: 0x888888, transparent: true, opacity: 0.3 })
    );
    STATE.scene.add(STATE.moonOrbitLine);
}

// ======== 节气标签（Sprite）========
export function createSolarTermLabels() {
    const mainTerms = [0, 6, 12, 18]; // 春分、夏至、秋分、冬至

    SOLAR_TERMS.forEach(function (term, idx) {
        const isMain = mainTerms.indexOf(idx) !== -1;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        canvas.width = 256;
        canvas.height = 64;
        ctx.fillStyle = term.color;
        ctx.font = (isMain ? 'Bold 36px' : '24px') + ' sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(term.name, 128, 32);

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: isMain ? 1 : 0.6 });
        const sprite = new THREE.Sprite(mat);

        const rad = term.angle * Math.PI / 180;
        const x = Math.cos(rad) * (ORBIT_RADIUS + 35);
        const z = -Math.sin(rad) * (ORBIT_RADIUS + 35);
        sprite.position.set(x, isMain ? 10 : 6, z);
        sprite.scale.set(isMain ? 35 : 22, isMain ? 12 : 8, 1);
        sprite.userData = { angle: term.angle, termName: term.name, termIdx: idx };

        STATE.scene.add(sprite);
        STATE.solarTermSprites.push(sprite);
    });
}
