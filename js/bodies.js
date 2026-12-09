// 创建天体：太阳、地球（晨昏 shader + 夜灯）、月球（5°白道）、轨道、晨昏线、节气标签、城市标记、地面视角

import * as THREE from 'three';
import { createEarthMaterials, createPhotosphere, createSkyDome } from './materials.js';
import {
    STATE,
    ORBIT_RADIUS,
    SUN_RADIUS,
    MOON_ORBIT_RADIUS,
    EARTH_RADIUS,
    MOON_RADIUS,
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

const detailMaps = [];
const texturePath = '/earth-sun-seasons/textures/';

function loadMap(name, colorSpace = THREE.NoColorSpace, detail = null) {
    const tex = STATE.texLoader.load(texturePath + name);
    tex.colorSpace = colorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.anisotropy = Math.min(4, STATE.renderer.capabilities.getMaxAnisotropy());
    if (detail) detailMaps.push({ ...detail, texture: tex, requested: false });
    return tex;
}

export function upgradeMaps(view) {
    if (navigator.connection?.saveData) return;
    const images = new THREE.ImageLoader();
    for (const map of detailMaps) {
        if (map.requested || !map.views.includes(view)) continue;
        map.requested = true;
        images.load(texturePath + map.name, image => {
            map.texture.dispose();
            map.texture.image = image;
            map.texture.needsUpdate = true;
        }, undefined, () => {
            map.requested = false;
        });
    }
}

export function createSun() {
    STATE.sun = new THREE.Mesh(new THREE.SphereGeometry(SUN_RADIUS, 80, 48),
        createPhotosphere(loadMap('preview/photosphere.webp', THREE.NoColorSpace,
            { name: 'photosphere.webp', views: ['sun', 'ground'] })));
    STATE.scene.add(STATE.sun);
    // An optically thin corona. The photosphere itself occludes the billboard.
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    gradient.addColorStop(0, 'rgba(255,240,199,0.50)');
    gradient.addColorStop(0.32, 'rgba(255,225,167,0.36)');
    gradient.addColorStop(0.36, 'rgba(252,198,135,0.15)');
    gradient.addColorStop(0.55, 'rgba(245,168,105,0.055)');
    gradient.addColorStop(1, 'rgba(233,150,95,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const corona = new THREE.Sprite(new THREE.SpriteMaterial({
        map, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    corona.scale.set(SUN_RADIUS * 4.4, SUN_RADIUS * 4.4, 1);
    corona.raycast = () => {};
    STATE.sun.add(corona);
}

export function orbitRadiusAt(angle) {
    // The scene uses apparent solar longitude. Perihelion falls in early January.
    const e = 0.0167;
    return ORBIT_RADIUS * (1 - e * e) / (1 + e * Math.cos(angle - 282.94 * Math.PI / 180));
}

export function createOrbit() {
    const orbit = new THREE.Group();
    const points = [], ticks = [];
    for (let i = 0; i <= 360; i++) {
        const angle = i * Math.PI / 180;
        const r = orbitRadiusAt(angle);
        const dx = Math.cos(angle), dz = -Math.sin(angle);
        points.push(new THREE.Vector3(dx * r, 0, dz * r));
        if (i < 360 && i % 5 === 0) {
            const len = i % 90 === 0 ? 9 : i % 15 === 0 ? 5 : 1.8;
            ticks.push(new THREE.Vector3(dx * (r+2), 0, dz * (r+2)),
                new THREE.Vector3(dx * (r+2+len), 0, dz * (r+2+len)));
        }
    }
    orbit.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineBasicMaterial({ color: 0xbfa98a, transparent: true, opacity: 0.56 })));
    orbit.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ticks),
        new THREE.LineBasicMaterial({ color: 0xbfa98a, transparent: true, opacity: 0.57 })));
    STATE.orbit = orbit;
    STATE.scene.add(orbit);
}

// ======== 地球 ========
export function createEarth() {
    STATE.earthGroup = new THREE.Group();

    const res = STATE.renderer.capabilities.maxTextureSize >= 8192 && window.innerWidth > 760 ? '8k' : '4k';
    const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 112, 72);
    const earthViews = ['earth'];
    const mats = createEarthMaterials(
        loadMap('preview/Earth_day.jpg', THREE.SRGBColorSpace,
            { name: 'Earth_day_' + res + '.jpg', views: earthViews }),
        loadMap('preview/Earth_lights.jpg', THREE.SRGBColorSpace,
            { name: 'Earth_lights_' + res + '.jpg', views: earthViews }),
        loadMap('preview/cloud-cover.webp', THREE.NoColorSpace, { name: 'cloud-cover.webp', views: earthViews }),
        loadMap('preview/earth-relief.png', THREE.NoColorSpace, { name: 'earth-relief.png', views: earthViews })
    );
    STATE.earth = new THREE.Mesh(earthGeo, mats.surface);
    STATE.earthGroup.add(STATE.earth);
    STATE.clouds = new THREE.Mesh(earthGeo, mats.cloud);
    STATE.clouds.scale.setScalar(1.004);
    STATE.atmosphere = new THREE.Mesh(earthGeo, mats.air);
    STATE.atmosphere.scale.setScalar(1.035);
    STATE.earth.add(STATE.atmosphere, STATE.clouds);
    STATE.guides = new THREE.Group();
    STATE.earth.add(STATE.guides);

    // Keep the axis slender so its length is visible without covering the surface.
    const axisLen = EARTH_RADIUS * 1.45;
    const axis = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 2 * axisLen, 8),
        new THREE.MeshBasicMaterial({color: 0x9cd4cd}));
    STATE.guides.add(axis);
    const north = new THREE.Mesh(new THREE.ConeGeometry(0.29, 1.0, 16),
        new THREE.MeshBasicMaterial({color: 0xc0e5db}));
    north.position.y = axisLen;
    axis.add(north);

    CITIES.forEach(addCityMarker);
    const termGeo = new THREE.BufferGeometry();
    termGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(129 * 3), 3));
    STATE.terminatorLine = new THREE.Line(termGeo,
        new THREE.LineBasicMaterial({ color: 0xfbcd8e, transparent: true, opacity: 0.65, depthWrite: false }));
    STATE.terminatorLine.frustumCulled = false;
    STATE.guides.add(STATE.terminatorLine);

    const guideRadius = EARTH_RADIUS * 1.007;
    STATE.guides.add(makeCircleLine(guideRadius, 0, 0xccdcd4, 0.36));
    for (const lat of [-66.56, -23.44, 23.44, 66.56]) {
        const a = lat * Math.PI / 180;
        const line = makeCircleLine(guideRadius * Math.cos(a), guideRadius * Math.sin(a), 0x9ec6cd, 0.38, true);
        STATE.guides.add(line);
    }
    // A hollow target at the subsolar point, oriented in the globe's local frame.
    STATE.subsolar = new THREE.Mesh(new THREE.RingGeometry(0.20, 0.31, 36),
        new THREE.MeshBasicMaterial({color: 0xffdc8e, depthWrite: false, side: THREE.DoubleSide}));
    STATE.guides.add(STATE.subsolar);
    // 地轴倾斜
    STATE.earthGroup.rotation.x = STATE.axialTiltOn ? AXIAL_TILT_RAD : 0;
    STATE.scene.add(STATE.earthGroup);
}

function makeCircleLine(radius, y, color, opacity, dashed = false) {
    const pts = [];
    for (let i = 0; i <= 192; i++) {
        const a = (i / 192) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, y, Math.sin(a) * radius));
    }
    const params = {color, transparent: true, opacity, depthWrite: false};
    const material = dashed ? new THREE.LineDashedMaterial({...params, dashSize: 0.38, gapSize: 0.28})
                            : new THREE.LineBasicMaterial(params);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), material);
    if (dashed) line.computeLineDistances();
    return line;
}

// ======== 城市标记（含自定义城市）========
export function addCityMarker(city) {
    const pos = latLonToVec3(city.lat, city.lon, EARTH_RADIUS * 1.014);
    const marker = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 10, 8),
        new THREE.MeshBasicMaterial({ color: city.color })
    );
    marker.position.copy(pos);
    marker.userData.city = city;
    STATE.guides.add(marker);

    const container = document.getElementById('canvas-container');
    const label = document.createElement('button');
    label.type = 'button';
    label.textContent = city.name;
    label.className = 'city-label';
    label.setAttribute('aria-label', '切换到' + city.name);
    label.addEventListener('click', function (e) {
        e.stopPropagation();
        window.dispatchEvent(new CustomEvent('seasons:select-city', { detail: city }));
    });
    container.appendChild(label);

    STATE.cityElements.push({ marker: marker, label: label, localPos: pos, city: city });
}

// 移除自定义城市标记
export function removeCityMarker(entry) {
    STATE.guides.remove(entry.marker);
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
    const moonGeo = new THREE.SphereGeometry(MOON_RADIUS, 96, 56);
    const moonMat = new THREE.MeshStandardMaterial({
        map: loadMap('preview/lro-albedo.webp', THREE.SRGBColorSpace,
            { name: 'lro-albedo.webp', views: ['earth', 'ground'] }),
        normalMap: loadMap('preview/lola-normals.webp', THREE.NoColorSpace,
            { name: 'lola-normals.webp', views: ['earth', 'ground'] }),
        displacementMap: loadMap('lola-height.webp'), displacementScale: MOON_RADIUS * 22000 / 1737400,
        displacementBias: -MOON_RADIUS * 11000 / 1737400,
        normalScale: new THREE.Vector2(1.3, 1.3), roughness: 1, metalness: 0, color: 0xd7d6d3,
    });
    STATE.moon = new THREE.Mesh(moonGeo, moonMat);
    STATE.scene.add(STATE.moon);

    // 月球轨道线：与月球实际运行面一致（同一白道面，修复"脱轨"）
    const moPts = [];
    for (let i = 0; i <= 96; i++) {
        moPts.push(moonOffset((i / 96) * Math.PI * 2, MOON_ORBIT_RADIUS));
    }
    STATE.moonOrbitLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(moPts),
        new THREE.LineBasicMaterial({ color: 0x9aa4a0, transparent: true, opacity: 0.34 })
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
        canvas.width = 320;
        canvas.height = 96;
        ctx.font = (isMain ? '600 54px serif' : '500 38px sans-serif');
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 6;
        ctx.strokeStyle = 'rgba(5, 10, 16, 0.88)';
        ctx.strokeText(term.name, 160, 48);
        ctx.fillStyle = ['#b8e2bb', '#f6c38f', '#e8be98', '#bce0f6'][Math.floor(idx / 6)];
        ctx.fillText(term.name, 160, 48);

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        const baseOpacity = isMain ? 1 : 0.88;
        const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: baseOpacity, depthWrite: false });
        const sprite = new THREE.Sprite(mat);

        const rad = term.angle * Math.PI / 180;
        const labelRadius = ORBIT_RADIUS + (isMain ? 76 : 68);
        const x = Math.cos(rad) * labelRadius;
        const z = -Math.sin(rad) * labelRadius;
        const sx = isMain ? 62 : 42;
        const sy = isMain ? 18.6 : 12.6;
        sprite.position.set(x, isMain ? 12 : 7, z);
        sprite.scale.set(sx, sy, 1);
        sprite.userData = { angle: term.angle, termName: term.name, termIdx: idx, isMain, baseOpacity, sx, sy };

        STATE.scene.add(sprite);
        STATE.solarTermSprites.push(sprite);
    });
}

// ======== 地面视角（太阳周日视运动，站在城市看天空）========
// local ENU 坐标系：+X 东、+Y 天顶、+Z 北
export function createGroundView() {
    const group = new THREE.Group();
    const sky = createSkyDome();
    sky.renderOrder = -3;
    group.add(sky);

    // 地面圆盘：提供真实地平遮挡（盘以下=大地，以上=天空）
    const groundGeo = new THREE.CircleGeometry(600, 128);
    const groundMat = new THREE.MeshBasicMaterial({
        color: 0x17242d,
        side: THREE.DoubleSide, depthWrite: true,
    });
    const groundDisc = new THREE.Mesh(groundGeo, groundMat);
    groundDisc.rotation.x = -Math.PI / 2; // 圆盘默认朝 +Z，转到水平（法线朝 +Y 天顶）
    group.add(groundDisc);

    // 地平线圆与地面罗盘刻度环
    const horizon = makeCircleLine(50, 0.04, 0xb3c7bc, 0.85);
    group.add(horizon);
    group.add(makeCircleLine(33, 0.03, 0x8ea39c, 0.22));
    group.add(makeCircleLine(17, 0.03, 0x8ea39c, 0.18));
    const spokes = [];
    for (let deg = 0; deg < 180; deg += 45) {
        const a = deg * Math.PI / 180;
        spokes.push(
            new THREE.Vector3(Math.sin(a) * 50, 0.03, Math.cos(a) * 50),
            new THREE.Vector3(-Math.sin(a) * 50, 0.03, -Math.cos(a) * 50)
        );
    }
    group.add(new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(spokes),
        new THREE.LineBasicMaterial({ color: 0x8ea39c, transparent: true, opacity: 0.22, depthWrite: false })
    ));

    const marks = [];
    for (let degree = 0; degree < 360; degree += 5) {
        const angle = degree * Math.PI / 180;
        const height = degree % 45 === 0 ? 1.8 : degree % 15 === 0 ? 1.0 : 0.42;
        marks.push(new THREE.Vector3(50 * Math.sin(angle), 0.04, 50 * Math.cos(angle)),
            new THREE.Vector3(50 * Math.sin(angle), height, 50 * Math.cos(angle)));
    }
    group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(marks),
        new THREE.LineBasicMaterial({color: 0xc2d2cd, transparent: true, opacity: 0.72})));

    // 方位标记（东南西北）
    const dirs = [
        { t: '北', x: 0, z: -54 }, { t: '南', x: 0, z: 54 },
        { t: '东', x: 54, z: 0 }, { t: '西', x: -54, z: 0 },
    ];
    dirs.forEach(function (d) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 64;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#e4eadc';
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
        new THREE.LineBasicMaterial({ color: 0xf9cf8e, transparent: true, opacity: 1.0 }));
    group.add(arcDay);

    const arcNightGeo = new THREE.BufferGeometry();
    arcNightGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3));
    const arcNight = new THREE.Line(arcNightGeo,
        new THREE.LineBasicMaterial({ color: 0x445566, transparent: true, opacity: 0.35 }));
    group.add(arcNight);

    // Solstice comparison traces are clipped to the observer's real horizon.
    const solstices = [0xf5a97c, 0xb9defb].map(color => {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3));
        const trace = new THREE.Line(geometry, new THREE.LineDashedMaterial({
            color, transparent: true, opacity: 0.9, dashSize: 1.65, gapSize: 0.7,
        }));
        group.add(trace);
        return trace;
    });
    const moonArcGeo = new THREE.BufferGeometry();
    moonArcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3));
    const moonArc = new THREE.Line(moonArcGeo,
        new THREE.LineDashedMaterial({ color: 0xb4d6ea, transparent: true, opacity: 0.56, dashSize: 0.7, gapSize: 0.5 }));
    group.add(moonArc);

    group.visible = false;
    STATE.earth.add(group);

    STATE.ground = { sky, solstices, group: group, arcDay: arcDay, arcNight: arcNight, moonArc: moonArc, arcPoints: ARC_POINTS };
}

// 把地面视角组定位/定向到指定城市
// 局部坐标系：+X 东、+Y 天顶、+Z 南（注意必须用右手系：
// (东,天顶,北) 是左手系，四元数无法表示反射矩阵，会导致朝向错误）
export function orientGroundView(city) {
    if (!STATE.ground) return;
    const up = latLonToVec3(city.lat, city.lon, 1).normalize();
    const axis = new THREE.Vector3(0, 1, 0); // 地球局部坐标中的自转轴
    const north = axis.clone().sub(up.clone().multiplyScalar(axis.dot(up)));
    if (north.lengthSq() < 1e-8) north.set(0, 0, -1);
    else north.normalize();
    const east = new THREE.Vector3().crossVectors(north, up).normalize();
    const south = north.clone().negate();
    const m = new THREE.Matrix4().makeBasis(east, up, south);
    STATE.ground.group.quaternion.setFromRotationMatrix(m);
    STATE.ground.group.position.copy(latLonToVec3(city.lat, city.lon, EARTH_RADIUS + 0.05));
}
