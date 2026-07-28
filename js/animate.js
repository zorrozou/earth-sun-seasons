// 主循环：时间推进 → 地球位置/自转 → 月球(白道面) → 晨昏线 → 相机跟随 → 标签投影 → 渲染

import * as THREE from 'three';
import {
    STATE, SPEED_LEVELS, ORBIT_RADIUS, MOON_ORBIT_RADIUS, EARTH_RADIUS,
    BEIJING_LON_RAD, BEIJING_LAT,
} from './state.js';
import {
    calculateOrbitAngle, calculateMoonPhase, calculateSunLatitude,
    solarLongitudeDeg, moonEclipticLatDeg, obliquityDeg,
    updateTimeDisplay, updateInfoPanel,
} from './astronomy.js';
import { moonOffset, orientGroundView, latLonToVec3 } from './bodies.js';

// 复用临时对象，避免每帧分配
const _tmpVec = new THREE.Vector3();
const _tmpVec2 = new THREE.Vector3();
const _tmpVec3 = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();

// 更新地球轨道位置 + 自转 + 月球 + 晨昏线
export function updateEarthPosition() {
    const orbitAngle = calculateOrbitAngle(STATE.simTime);

    // 椭圆轨道（太阳位于焦点）
    const e = 0.0167;
    const a = ORBIT_RADIUS;
    const r = a * (1 - e * e) / (1 + e * Math.cos(orbitAngle));
    const x = Math.cos(orbitAngle) * r;
    const z = -Math.sin(orbitAngle) * r;

    STATE.earthGroup.position.set(x, 0, z);
    // 立即更新世界矩阵（月球位置计算依赖它）
    STATE.earthGroup.updateMatrixWorld(true);

    // 地球自转（按北京时间，正午时北京所在经线正对太阳）
    const d = new Date(STATE.simTime);
    const beijingHour = (d.getUTCHours() + 8 + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600) % 24;
    const toSun = Math.atan2(-x, -z);
    const rotationFromNoon = (beijingHour - 12) * Math.PI / 12;
    STATE.earth.rotation.y = toSun + rotationFromNoon - BEIJING_LON_RAD;

    // 更新晨昏 shader uniform（世界空间中太阳方向）
    const sunDir = _tmpVec.set(-x, 0, -z).normalize();
    STATE.earth.material.uniforms.sunDirection.value.copy(sunDir);

    // 晨昏线（垂直于太阳方向的大圆，在地球局部坐标中）
    if (STATE.terminatorLine) {
        STATE.terminatorLine.visible = STATE.showTerminator;
        if (STATE.showTerminator) {
            STATE.earth.updateMatrixWorld(true);
            STATE.earth.getWorldQuaternion(_tmpQuat).invert();
            const localSun = _tmpVec2.copy(sunDir).applyQuaternion(_tmpQuat);
            // 构造与 localSun 垂直的基
            const basis = new THREE.Vector3(0, 1, 0);
            if (Math.abs(localSun.y) > 0.9) basis.set(1, 0, 0);
            const u = _tmpVec3.crossVectors(localSun, basis).normalize();
            const v = new THREE.Vector3().crossVectors(localSun, u).normalize();
            const pos = STATE.terminatorLine.geometry.attributes.position;
            const R = EARTH_RADIUS * 1.005;
            for (let i = 0; i <= 128; i++) {
                const t = (i / 128) * Math.PI * 2;
                const px = (u.x * Math.cos(t) + v.x * Math.sin(t)) * R;
                const py = (u.y * Math.cos(t) + v.y * Math.sin(t)) * R;
                const pz = (u.z * Math.cos(t) + v.z * Math.sin(t)) * R;
                pos.setXYZ(i, px, py, pz);
            }
            pos.needsUpdate = true;
        }
    }

    // 月球位置：黄道面 + 5°白道倾角（与轨道线同一平面，修复"脱轨"）
    if (STATE.moon) {
        const moonPhase = calculateMoonPhase(STATE.simTime);
        const sunLongitude = orbitAngle + Math.PI;
        const moonAngle = sunLongitude + moonPhase * 2 * Math.PI;

        const offset = moonOffset(moonAngle, MOON_ORBIT_RADIUS);
        STATE.moon.position.set(x + offset.x, offset.y, z + offset.z);

        // 潮汐锁定：月球自转周期 = 公转周期，同一面（纹理正面中心，局部 +X）始终朝向地球。
        // R_y(θ) 把局部 +X 映到 (cosθ, 0, −sinθ)，令其与"月球→地球"方向一致即可。
        const edx = x - STATE.moon.position.x;
        const edz = z - STATE.moon.position.z;
        STATE.moon.rotation.set(0, Math.atan2(-edz, edx), 0);

        // 月球轨道线跟随地球（线本身已含白道倾角）
        if (STATE.moonOrbitLine) {
            STATE.moonOrbitLine.position.set(x, 0, z);
        }
    }
}

// 更新城市标签投影
function updateCityLabels() {
    const camPos = STATE.camera.position;

    STATE.cityElements.forEach(function (city) {
        const worldPos = _tmpVec.copy(city.localPos);
        STATE.earth.localToWorld(worldPos);

        const earthWorldPos = _tmpVec2;
        STATE.earth.getWorldPosition(earthWorldPos);
        const toCamera = _tmpVec3.copy(camPos).sub(earthWorldPos).normalize();
        const surfaceNormal = worldPos.clone().sub(earthWorldPos).normalize();
        const dot = surfaceNormal.dot(toCamera);

        if (dot > 0.15) {
            const projected = worldPos.project(STATE.camera);
            if (projected.z < 1) {
                city.label.style.display = 'block';
                city.label.style.left = ((projected.x * 0.5 + 0.5) * window.innerWidth) + 'px';
                city.label.style.top = ((-projected.y * 0.5 + 0.5) * window.innerHeight) + 'px';
                const dist = camPos.distanceTo(worldPos);
                city.label.style.opacity = Math.max(0.4, Math.min(1, 80 / dist));
            } else {
                city.label.style.display = 'none';
            }
        } else {
            city.label.style.display = 'none';
        }
    });
}

// 相机跟随：地球视角跟地球；地面视角站在城市表面
function updateCameraFollow() {
    if (STATE.currentViewMode === 'earth' && STATE.earthGroup) {
        const offset = _tmpVec.copy(STATE.camera.position).sub(STATE.controls.target);
        STATE.controls.target.lerp(STATE.earthGroup.position, 0.1);
        STATE.camera.position.copy(STATE.controls.target).add(offset);
    } else if (STATE.currentViewMode === 'ground' && STATE.ground && STATE.ground.camLocalPos) {
        // 相机与地面组刚性共转：相机/注视点保存在组的局部坐标系中，
        // 每帧用组的最新世界矩阵还原 → 地球自转时相机精确跟着转
        STATE.camera.position.copy(STATE.ground.camLocalPos)
            .applyMatrix4(STATE.ground.group.matrixWorld);
        STATE.controls.target.copy(STATE.ground.tgtLocalPos)
            .applyMatrix4(STATE.ground.group.matrixWorld);
    }
}

// 月球高度角/方位角（当地水平坐标；与 3D 月球同模型，保证标记与月球网格重合）
function moonAltAz(t, lat, lonOffsetDeg, eps) {
    const phase = calculateMoonPhase(t);
    const sunLonDeg = solarLongitudeDeg(t);
    const lamTrue = (sunLonDeg + phase * 360) * Math.PI / 180; // 月球真黄经
    const beta = moonEclipticLatDeg(t) * Math.PI / 180;        // 月球黄纬（场景同模型）

    // 黄赤道转换
    const decl = Math.asin(
        Math.sin(beta) * Math.cos(eps) + Math.cos(beta) * Math.sin(eps) * Math.sin(lamTrue));
    const raM = Math.atan2(
        Math.sin(lamTrue) * Math.cos(eps) - Math.tan(beta) * Math.sin(eps),
        Math.cos(lamTrue));
    const sunLonRad = sunLonDeg * Math.PI / 180;
    const raS = Math.atan2(Math.sin(sunLonRad) * Math.cos(eps), Math.cos(sunLonRad));

    // 时角 = 太阳时角 + 日月经度差（场景按时钟对齐太阳，不用均时差，与 3D 一致）
    const d = new Date(t);
    const bjHour = (d.getUTCHours() + 8 + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600) % 24;
    // 场景按北京经线对齐太阳，其它城市按经度差补时角
    const H = (bjHour - 12) * 15 * Math.PI / 180 + lonOffsetDeg * Math.PI / 180 + (raS - raM);

    const sinAlt = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H);
    const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
    const az = Math.atan2(Math.sin(H),
        Math.cos(H) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat)) + Math.PI;
    return { alt: alt, az: az };
}

// 地面视角：太阳周日视运动弧线 + 当前太阳位置
// 当地水平坐标：+X 东、+Y 天顶、+Z 南（方位角自北起算，故 z 取负）
function updateGroundArc() {
    if (!STATE.ground || !STATE.ground.group.visible) return;
    const g = STATE.ground;
    const city = STATE.infoCity;
    const lat = city.lat * Math.PI / 180;

    const orbitAngle = calculateOrbitAngle(STATE.simTime);
    const declDeg = calculateSunLatitude(orbitAngle, STATE.simTime);
    const decl = declDeg * Math.PI / 180;

    // 正午太阳方位（北半球看南/南半球看北/热带随直射点），供相机跟随使用
    g.lookAz = (city.lat >= declDeg) ? Math.PI : 0;

    const d = new Date(STATE.simTime);
    const beijingHour = (d.getUTCHours() + 8 + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600) % 24;

    // 地面模式下：太阳/月球网格每帧按弧线公式方向精确放置（以城市为基准点），
    // 保证天上只有一个太阳/月亮且正好落在弧线上；退出地面视角时恢复（ui.js）
    const q = _tmpQuat;
    g.group.getWorldQuaternion(q);
    const cityW = _tmpVec3;
    g.group.getWorldPosition(cityW);

    // 场景以北京经线(116.397°E)对齐太阳，其它城市按经度差补时角
    const lonOffsetDeg = city.lon - 116.397;

    const R = 48;
    const posDay = g.arcDay.geometry.attributes.position;
    const posNight = g.arcNight.geometry.attributes.position;
    const n = g.arcPoints;
    let nDay = 0, nNight = 0;

    // 昼弧/夜弧分别连续填充 + drawRange 截断，避免"藏点"导致的长线尖刺
    for (let i = 0; i < n; i++) {
        const hour = (i / (n - 1)) * 24;
        const H = (hour - 12) * 15 * Math.PI / 180 + lonOffsetDeg * Math.PI / 180; // 时角
        const sinAlt = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H);
        const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
        // 方位角（自北向东），NOAA 公式
        const az = Math.atan2(Math.sin(H),
            Math.cos(H) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat)) + Math.PI;
        const px = Math.cos(alt) * Math.sin(az) * R;
        const py = Math.sin(alt) * R;
        const pz = -Math.cos(alt) * Math.cos(az) * R;

        if (alt >= -0.0145) { // 含折射修正的地平以上 → 昼弧
            posDay.setXYZ(nDay++, px, py, pz);
        } else {
            posNight.setXYZ(nNight++, px, py, pz);
        }
    }
    posDay.needsUpdate = true;
    posNight.needsUpdate = true;
    g.arcDay.geometry.setDrawRange(0, nDay);
    g.arcNight.geometry.setDrawRange(0, nNight);

    // ---- 月亮周日弧线：与 3D 场景同一模型（黄经 λ_sun+phase·360°，5° 白道）----
    // 对当天北京 0~24 点逐小时采样，转成地面高度角/方位角
    const dayStart = Math.floor((STATE.simTime + 8 * 3600000) / 86400000) * 86400000 - 8 * 36000000;
    const eps = obliquityDeg(STATE.simTime) * Math.PI / 180;
    const posMoon = g.moonArc.geometry.attributes.position;
    let nMoon = 0;

    for (let i = 0; i < n; i++) {
        const t = dayStart + (i / (n - 1)) * 24 * 3600000;
        const ma = moonAltAz(t, lat, lonOffsetDeg, eps);
        posMoon.setXYZ(nMoon++,
            Math.cos(ma.alt) * Math.sin(ma.az) * R,
            Math.sin(ma.alt) * R,
            -Math.cos(ma.alt) * Math.cos(ma.az) * R);
    }
    posMoon.needsUpdate = true;
    g.moonArc.geometry.setDrawRange(0, nMoon);

    // 月球网格放到月弧公式方向（月相纹理不变，视觉与弧线完全重合）
    const maNow = moonAltAz(STATE.simTime, lat, lonOffsetDeg, eps);
    const moonDirW = _tmpVec2.set(
        Math.cos(maNow.alt) * Math.sin(maNow.az),
        Math.sin(maNow.alt),
        -Math.cos(maNow.alt) * Math.cos(maNow.az)).applyQuaternion(q);
    STATE.moon.position.copy(cityW).addScaledVector(moonDirW, 120);

    // 当前太阳位置
    const H = (beijingHour - 12) * 15 * Math.PI / 180 + lonOffsetDeg * Math.PI / 180;
    const sinAlt = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H);
    const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
    const az = Math.atan2(Math.sin(H),
        Math.cos(H) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat)) + Math.PI;
    // 太阳网格放到日弧公式方向（视觉与弧线完全重合）
    const sunDirW = _tmpVec.set(
        Math.cos(alt) * Math.sin(az),
        Math.sin(alt),
        -Math.cos(alt) * Math.cos(az)).applyQuaternion(q);
    STATE.sun.position.copy(cityW).addScaledVector(sunDirW, 190);
}

// ======== 主循环 ========
export function animate() {
    requestAnimationFrame(animate);

    // 时间流逝
    const realNow = Date.now();
    let realElapsed = realNow - STATE.lastRealTime;
    if (realElapsed > 2000) realElapsed = 2000; // delta cap
    STATE.lastRealTime = realNow;

    if (!STATE.paused) {
        STATE.simTime += realElapsed * SPEED_LEVELS[STATE.currentSpeedIndex];
        updateEarthPosition();
        updateTimeDisplay();
        // 信息面板每 3 帧更新（降低 DOM 操作频率）
        if (STATE.frameCount % 3 === 0) {
            updateInfoPanel();
        }
    }

    // 太阳脉动
    if (STATE.sun) {
        const scale = 1 + Math.sin(Date.now() * 0.001) * 0.02;
        STATE.sun.scale.setScalar(scale);
    }

    // 相机跟随
    updateCameraFollow();

    // 地面视角太阳弧线
    updateGroundArc();

    // 标签投影（每 3 帧）
    if (STATE.frameCount % 3 === 0) {
        updateCityLabels();
    }

    STATE.controls.update();

    // 地面视角：把 OrbitControls 拖动/缩放的结果存回地面组局部系，
    // 实现"拖动=原地转头"且相机始终固定在地表
    if (STATE.currentViewMode === 'ground' && STATE.ground && STATE.ground.camLocalPos) {
        STATE.ground.camLocalPos.copy(
            STATE.ground.group.worldToLocal(STATE.camera.position.clone()));
        STATE.ground.tgtLocalPos.copy(
            STATE.ground.group.worldToLocal(STATE.controls.target.clone()));
    }

    STATE.renderer.render(STATE.scene, STATE.camera);
    STATE.frameCount++;
}
