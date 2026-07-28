// 创建天体：太阳、地球（晨昏 shader + 夜灯）、月球（5°白道）、轨道、晨昏线、节气标签、城市标记、地面视角

import * as THREE from 'three';
import {
    STATE,
    ORBIT_RADIUS,
    MOON_ORBIT_RADIUS,
    EARTH_RADIUS,
    AXIAL_TILT_RAD,
    MOON_ORBIT_INCL_RAD,
    SOLAR_TERMS,
    CITIES,
} from './state.js';

// ---- 经纬度 → 地球局部 3D 坐标（经度 0 朝 +Z，东经偏 +X）----
function latLonToVec3(latDeg, lonDeg, r) {
    const lat = latDeg * Math.PI / 180;
    const lon = lonDeg * Math.PI / 180;
    return new THREE.Vector3(
        r * Math.cos(lat) * Math.sin(lon),
        r * Math.sin(lat),
        r * Math.cos(lat) * Math.cos(lon)
    );
}
export { latLonToVec3 };

// ---- 晨昏 + 夜灯 Shader ----
const earthVertexShader = `
    varying vec2 vUv;
    varying vec3 vWorldNormal;
    varying vec3 vWorldPos;
    void main() {
        // 贴图经度校准 +0.25：three.js 球体 UV 把贴图 0° 经线放在局部 +X，
        // 而 latLonToVec3 把 0° 经线放在 +Z，相差 90°（0.25 个纹理周长）。
        // 自定义 ShaderMaterial 不会应用 texture.offset，必须在这里偏移 UV。
        vUv = vec2(uv.x + 0.25, uv.y);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
    }
`;

const earthFragmentShader = `
    uniform sampler2D dayTexture;
    uniform sampler2D nightTexture;
    uniform float hasNight;
    uniform vec3 sunDirection;
    varying vec2 vUv;
    varying vec3 vWorldNormal;
    varying vec3 vWorldPos;
    void main() {
        vec3 dayColor = texture2D(dayTexture, vUv).rgb;
        vec3 normal = normalize(vWorldNormal);
        vec3 sunDir = normalize(sunDirection);
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotl = dot(normal, sunDir);

        // 昼夜过渡带
        float dayMix = smoothstep(-0.12, 0.25, ndotl);

        // ---- 白天侧：伽马提亮 + 朗伯漫反射（向阳面更亮，有球体立体感）----
        float diffuse = clamp(ndotl, 0.0, 1.0);
        vec3 dayLit = pow(dayColor, vec3(0.8)) * (0.75 + 0.6 * diffuse) * 1.22;

        // ---- 海洋太阳耀斑：用蓝色占比近似海洋掩码 ----
        float oceanMask = smoothstep(0.02, 0.08, dayColor.b * 1.3 - max(dayColor.r, dayColor.g));
        vec3 halfVec = normalize(sunDir + viewDir);
        float spec = pow(clamp(dot(normal, halfVec), 0.0, 1.0), 60.0);
        dayLit += vec3(1.0, 0.98, 0.9) * spec * oceanMask * 0.45 * dayMix;

        // ---- 大气边缘光（菲涅尔）：昼侧一圈蓝色光晕 ----
        float fresnel = pow(1.0 - abs(dot(viewDir, normal)), 2.5);
        dayLit += vec3(0.3, 0.55, 1.0) * fresnel * 0.42 * dayMix;

        // ---- 夜晚侧：城市灯光 ----
        vec3 nightColor = hasNight > 0.5
            ? texture2D(nightTexture, vUv).rgb * vec3(1.15, 1.1, 0.9) * 1.35
            : vec3(0.015, 0.02, 0.05);

        gl_FragColor = vec4(mix(nightColor, dayLit, dayMix), 1.0);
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

    // ---- 地球网格（白天贴图 + 夜晚城市灯光）----
    const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 64, 64);
    // 纹理分辨率按设备能力选择：支持 8192 的设备用 8K 原图，
    // 部分老旧移动设备 maxTextureSize 只有 4096，自动退回 4K 避免黑地球
    const maxTexSize = STATE.renderer.capabilities.maxTextureSize;
    const earthRes = maxTexSize >= 8192 ? '8k' : '4k';
    // 各向异性过滤：斜视地表时显著更清晰
    const aniso = Math.min(8, STATE.renderer.capabilities.getMaxAnisotropy());

    const dayTex = STATE.texLoader.load('/earth-sun-seasons/textures/Earth_day_' + earthRes + '.jpg');
    dayTex.colorSpace = THREE.SRGBColorSpace;
    // 经度校准在顶点着色器中完成（vUv.x + 0.25），此处只需开启水平回绕
    dayTex.wrapS = THREE.RepeatWrapping;
    dayTex.anisotropy = aniso;

    const nightTex = STATE.texLoader.load('/earth-sun-seasons/textures/Earth_lights_' + earthRes + '.jpg',
        undefined, undefined, function () {
            // 夜灯贴图加载失败时退回纯色夜面
            STATE.earth.material.uniforms.hasNight.value = 0;
        });
    nightTex.colorSpace = THREE.SRGBColorSpace;
    nightTex.wrapS = THREE.RepeatWrapping;
    nightTex.anisotropy = aniso;

    const earthMat = new THREE.ShaderMaterial({
        uniforms: {
            dayTexture: { value: dayTex },
            nightTexture: { value: nightTex },
            hasNight: { value: 1 },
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
    CITIES.forEach(addCityMarker);

    // ---- 晨昏线（大圆，顶点在 animate 中按太阳方向每帧更新）----
    const termGeo = new THREE.BufferGeometry();
    const termPositions = new Float32Array(129 * 3);
    termGeo.setAttribute('position', new THREE.BufferAttribute(termPositions, 3));
    STATE.terminatorLine = new THREE.Line(termGeo,
        new THREE.LineBasicMaterial({ color: 0xFFDD55, transparent: true, opacity: 0.85 }));
    STATE.earth.add(STATE.terminatorLine);

    // ---- 赤道线 ----
    STATE.earth.add(makeCircleLine(15.1, 0, 0xFF0000, 0.5));
    // ---- 北回归线 ----
    const tLat = 23.5 * Math.PI / 180;
    const tR = 15.1 * Math.cos(tLat);
    const tY = 15.1 * Math.sin(tLat);
    STATE.earth.add(makeCircleLine(tR, tY, 0xFFA500, 0.4));
    // ---- 南回归线 ----
    STATE.earth.add(makeCircleLine(tR, -tY, 0x00BFFF, 0.4));

    // 地轴倾斜
    STATE.earthGroup.rotation.x = AXIAL_TILT_RAD;
    STATE.scene.add(STATE.earthGroup);
}

function makeCircleLine(radius, y, color, opacity) {
    const pts = [];
    for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, y, Math.sin(a) * radius));
    }
    return new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: color, transparent: true, opacity: opacity })
    );
}

// ======== 城市标记（含自定义城市）========
export function addCityMarker(city) {
    const pos = latLonToVec3(city.lat, city.lon, EARTH_RADIUS + 0.1);
    const marker = new THREE.Mesh(
        new THREE.SphereGeometry(0.08, 8, 8),
        new THREE.MeshBasicMaterial({ color: city.color })
    );
    marker.position.copy(pos);
    marker.userData.city = city;
    STATE.earth.add(marker);

    const container = document.getElementById('canvas-container');
    const label = document.createElement('div');
    label.textContent = city.name;
    label.style.cssText = 'position:absolute;color:rgba(255,255,255,0.8);font-size:11px;pointer-events:none;white-space:nowrap;transform:translate(-50%,-100%);text-shadow:0 0 4px rgba(0,0,0,0.8);';
    container.appendChild(label);

    STATE.cityElements.push({ marker: marker, label: label, localPos: pos, city: city });
}

// 移除自定义城市标记
export function removeCityMarker(entry) {
    STATE.earth.remove(entry.marker);
    entry.marker.geometry.dispose();
    entry.marker.material.dispose();
    if (entry.label.parentNode) entry.label.parentNode.removeChild(entry.label);
}

// ======== 月球（白道相对黄道面倾角 5°）========
// 白道面内角度 → 世界坐标偏移（绕升交点轴倾斜 MOON_ORBIT_INCL_RAD）
export function moonOffset(angleRad, radius) {
    const x = Math.cos(angleRad) * radius;
    const zFlat = -Math.sin(angleRad) * radius;
    // 绕 +X 轴（升交点方向）倾斜：y' = -z·sin(i)，z' = z·cos(i)
    return new THREE.Vector3(
        x,
        -zFlat * Math.sin(MOON_ORBIT_INCL_RAD),
        zFlat * Math.cos(MOON_ORBIT_INCL_RAD)
    );
}

export function createMoon() {
    const moonGeo = new THREE.SphereGeometry(4, 32, 32);
    const moonTex = STATE.texLoader.load('/earth-sun-seasons/textures/Moon_2k.jpg');
    moonTex.colorSpace = THREE.SRGBColorSpace;
    moonTex.anisotropy = Math.min(8, STATE.renderer.capabilities.getMaxAnisotropy());
    const moonMat = new THREE.MeshPhongMaterial({ map: moonTex, shininess: 1 });
    STATE.moon = new THREE.Mesh(moonGeo, moonMat);
    STATE.scene.add(STATE.moon);

    // 月球轨道线：与月球实际运行面一致（同一白道面，修复"脱轨"）
    const moPts = [];
    for (let i = 0; i <= 64; i++) {
        moPts.push(moonOffset((i / 64) * Math.PI * 2, MOON_ORBIT_RADIUS));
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

// ======== 地面视角（太阳周日视运动，站在城市看天空）========
// local ENU 坐标系：+X 东、+Y 天顶、+Z 北
export function createGroundView() {
    const group = new THREE.Group();

    // 地面圆盘：提供真实地平遮挡（盘以下=大地，以上=天空）
    const groundGeo = new THREE.CircleGeometry(50, 48);
    const groundMat = new THREE.MeshBasicMaterial({
        color: 0x0e141b, transparent: true, opacity: 0.8,
        side: THREE.DoubleSide, depthWrite: true,
    });
    const groundDisc = new THREE.Mesh(groundGeo, groundMat);
    groundDisc.rotation.x = -Math.PI / 2; // 圆盘默认朝 +Z，转到水平（法线朝 +Y 天顶）
    group.add(groundDisc);

    // 地平线圆
    const horizon = makeCircleLine(50, 0, 0x99DDFF, 0.85);
    group.add(horizon);

    // 方位标记（东南西北）
    const dirs = [
        { t: '北', x: 0, z: -54 }, { t: '南', x: 0, z: 54 },
        { t: '东', x: 54, z: 0 }, { t: '西', x: -54, z: 0 },
    ];
    dirs.forEach(function (d) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 64;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#88CCFF';
        ctx.font = 'Bold 40px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(d.t, 32, 32);
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.9 }));
        sp.position.set(d.x, 4, d.z);
        sp.scale.set(7, 7, 1);
        group.add(sp);
    });

    // 太阳周日视运动弧线（昼弧金色 / 夜弧暗灰，顶点每帧更新）
    const ARC_POINTS = 97;
    const arcDayGeo = new THREE.BufferGeometry();
    arcDayGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3));
    const arcDay = new THREE.Line(arcDayGeo,
        new THREE.LineBasicMaterial({ color: 0xFFCC33, transparent: true, opacity: 1.0 }));
    group.add(arcDay);

    const arcNightGeo = new THREE.BufferGeometry();
    arcNightGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3));
    const arcNight = new THREE.Line(arcNightGeo,
        new THREE.LineBasicMaterial({ color: 0x445566, transparent: true, opacity: 0.35 }));
    group.add(arcNight);

    // 月亮周日弧线（全天轨迹，苍白色）+ 当前月球位置标记
    const moonArcGeo = new THREE.BufferGeometry();
    moonArcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3));
    const moonArc = new THREE.Line(moonArcGeo,
        new THREE.LineBasicMaterial({ color: 0xAFC8E8, transparent: true, opacity: 0.6 }));
    group.add(moonArc);

    const moonMarker = new THREE.Mesh(
        new THREE.SphereGeometry(1.6, 16, 16),
        new THREE.MeshBasicMaterial({ color: 0xDDE8F5 })
    );
    moonMarker.visible = false; // 位置指示由 3D 月球网格担任，避免"两个月亮"
    group.add(moonMarker);

    // 当前太阳位置标记（球体 + 光晕，远距离也找得到）
    const sunMarker = new THREE.Mesh(
        new THREE.SphereGeometry(2.0, 16, 16),
        new THREE.MeshBasicMaterial({ color: 0xFFDD33 })
    );
    const mgc = document.createElement('canvas');
    mgc.width = mgc.height = 128;
    const mgx = mgc.getContext('2d');
    const mgr = mgx.createRadialGradient(64, 64, 0, 64, 64, 64);
    mgr.addColorStop(0, 'rgba(255,230,130,0.7)');
    mgr.addColorStop(0.4, 'rgba(255,200,80,0.25)');
    mgr.addColorStop(1, 'rgba(255,160,40,0)');
    mgx.fillStyle = mgr;
    mgx.fillRect(0, 0, 128, 128);
    const mglowTex = new THREE.CanvasTexture(mgc);
    mglowTex.colorSpace = THREE.SRGBColorSpace;
    const mglow = new THREE.Sprite(new THREE.SpriteMaterial({ map: mglowTex, transparent: true, opacity: 0.9 }));
    mglow.scale.set(14, 14, 1);
    sunMarker.add(mglow);
    sunMarker.visible = false; // 位置指示由 3D 太阳网格担任，避免"两个太阳"
    group.add(sunMarker);

    group.visible = false;
    STATE.earth.add(group);

    STATE.ground = { group: group, arcDay: arcDay, arcNight: arcNight, sunMarker: sunMarker, moonArc: moonArc, moonMarker: moonMarker, arcPoints: ARC_POINTS };
}

// 把地面视角组定位/定向到指定城市
// 局部坐标系：+X 东、+Y 天顶、+Z 南（注意必须用右手系：
// (东,天顶,北) 是左手系，四元数无法表示反射矩阵，会导致朝向错误）
export function orientGroundView(city) {
    if (!STATE.ground) return;
    const up = latLonToVec3(city.lat, city.lon, 1).normalize();
    const axis = new THREE.Vector3(0, 1, 0); // 地球局部坐标中的自转轴
    const north = axis.clone().sub(up.clone().multiplyScalar(axis.dot(up))).normalize();
    const east = new THREE.Vector3().crossVectors(north, up).normalize();
    const south = north.clone().negate();
    const m = new THREE.Matrix4().makeBasis(east, up, south);
    STATE.ground.group.quaternion.setFromRotationMatrix(m);
    STATE.ground.group.position.copy(latLonToVec3(city.lat, city.lon, EARTH_RADIUS + 0.05));
}
