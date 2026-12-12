// 主循环：时间推进 → 地球位置/自转 → 月球(白道面) → 晨昏线 → 相机跟随 → 标签投影 → 渲染

import * as THREE from 'three';
import {
    STATE, SPEED_LEVELS, MOON_ORBIT_RADIUS, MOON_ORBIT_SAMPLE_MS, EARTH_RADIUS,
    STD_MERIDIAN_RAD,
} from './state.js';
import {
    calculateOrbitAngle, solarLongitudeDeg, calculateSunLatitude, lunarPosition,
    obliquityDeg, equationOfTime,
    solarHourAngleRad, getCurrentSolarTerm, updateTimeDisplay, updateInfoPanel,
} from './astronomy.js';
import { lunarDirection, orbitRadiusAt } from './bodies.js';

// 复用临时对象，避免每帧分配
const _tmpVec = new THREE.Vector3();
const _tmpVec2 = new THREE.Vector3();
const _tmpVec3 = new THREE.Vector3();
const _tmpVec4 = new THREE.Vector3();
const _tmpVec5 = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _lunarFrame = new THREE.Matrix4();

// 与 materials.js 中 createSkyDome 保持一致的大气前景散射亮度，
// 用于地面视角补偿月面暗部，避免白天新月在蓝天中呈“纯黑洞”。
function groundSkyScatterRGB(dirY, dotSun, sunY) {
    const smoothstep = (e0, e1, x) => {
        const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
        return t * t * (3 - 2 * t);
    };
    const day = smoothstep(-0.15, 0.22, sunY);
    const dusk = Math.exp(-6.5 * Math.abs(sunY + 0.046));
    const horizon = Math.exp(-Math.max(dirY, 0) * 3.8);
    const forward = Math.pow(Math.max(dotSun, 0), 5);
    const alpha = 0.20 + 0.80 * Math.max(day, dusk);
    const r = (0.001 + 0.040 * day + horizon * (0.22 * day + 0.06 * dusk) + dusk * horizon * (0.15 + 0.85 * forward) * 0.75 + day * forward * 0.17) * alpha;
    const g = (0.0018 + 0.1452 * day + horizon * (0.30 * day + 0.038 * dusk) + dusk * horizon * (0.15 + 0.85 * forward) * 0.24 + day * forward * 0.16) * alpha;
    const b = (0.0045 + 0.3355 * day + horizon * (0.32 * day + 0.07 * dusk) + dusk * horizon * (0.15 + 0.85 * forward) * 0.055 + day * forward * 0.10) * alpha;
    return [r, g, b];
}

// 更新地球轨道位置 + 自转 + 月球 + 晨昏线
export function updateEarthPosition() {
    const orbitAngle = calculateOrbitAngle(STATE.simTime);

    // 椭圆轨道（太阳位于焦点）
    const r = orbitRadiusAt(orbitAngle);
    const x = Math.cos(orbitAngle) * r;
    const z = -Math.sin(orbitAngle) * r;

    STATE.earthGroup.rotation.x = STATE.axialTiltOn ? THREE.MathUtils.degToRad(obliquityDeg(STATE.simTime)) : 0;
    STATE.earthGroup.position.set(x, 0, z);
    // 立即更新世界矩阵（月球位置计算依赖它）
    STATE.earthGroup.updateMatrixWorld(true);

    // 地球自转（计入 120°E 东八区标准经线与均时差，使 3D 晨昏线与日出日落时刻严格一致）
    const utcMs = ((STATE.simTime % 86400000) + 86400000) % 86400000;
    const beijingHour = (utcMs / 3600000 + 8) % 24;
    const eotHours = equationOfTime(STATE.simTime) / 60;
    const toSun = Math.atan2(-x, -z * Math.cos(STATE.earthGroup.rotation.x));
    const rotationFromNoon = (beijingHour - 12 + eotHours) * Math.PI / 12;
    STATE.earth.rotation.y = toSun + rotationFromNoon - STD_MERIDIAN_RAD;

    // 更新晨昏 shader uniform（世界空间中太阳方向）
    const sunDir = _tmpVec.set(-x, 0, -z).normalize();
    STATE.earth.material.uniforms.sunDirection.value.copy(sunDir);

    // A slowly advected cloud composite, continuous across pause, seek and time lapse.
    STATE.earth.material.uniforms.cloudShift.value = (STATE.simTime / (86400000 * 56)) % 1;
    STATE.sun.rotation.y = (STATE.simTime / (86400000 * 25.4) % 1) * Math.PI * 2;
    STATE.earth.updateMatrixWorld(true);
    STATE.earth.getWorldQuaternion(_tmpQuat).invert();
    const localSun = _tmpVec2.copy(sunDir).applyQuaternion(_tmpQuat);
    STATE.subsolar.position.copy(localSun).multiplyScalar(EARTH_RADIUS * 1.009);
    STATE.subsolar.quaternion.setFromUnitVectors(_tmpVec3.set(0, 0, 1), localSun);

    // 晨昏线（垂直于太阳方向的大圆，在地球局部坐标中）
    if (STATE.terminatorLine) {
        STATE.terminatorLine.visible = STATE.showTerminator;
        if (STATE.showTerminator) {
            // 构造与 localSun 垂直的基
            const basis = Math.abs(localSun.y) > 0.9 ? _tmpVec4.set(1, 0, 0) : _tmpVec4.set(0, 1, 0);
            const u = _tmpVec3.crossVectors(localSun, basis).normalize();
            const v = _tmpVec5.crossVectors(localSun, u).normalize();
            const pos = STATE.terminatorLine.geometry.attributes.position;
            const R = EARTH_RADIUS * 1.007;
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

    // 月球方向来自地心黄经、黄纬，示意距离仍用固定半径。
    if (STATE.moon) {
        STATE.moon.material.uniforms.sunDirection.value.copy(sunDir);
        const moon = lunarPosition(STATE.simTime);
        const radial = lunarDirection(_tmpVec2, moon);
        STATE.moon.position.copy(STATE.earthGroup.position).addScaledVector(radial, MOON_ORBIT_RADIUS);
        // 简化的潮汐锁定，月球局部 +X 对准地心，含黄纬分量。
        STATE.moon.rotation.set(0, THREE.MathUtils.degToRad(moon.lon), -THREE.MathUtils.degToRad(moon.lat), 'YXZ');

        if (STATE.moonOrbitLine) {
            const ahead = lunarDirection(_tmpVec3, lunarPosition(STATE.simTime + MOON_ORBIT_SAMPLE_MS));
            const pole = _tmpVec4.crossVectors(radial, ahead).normalize();
            const back = _tmpVec5.crossVectors(radial, pole);
            STATE.moonOrbitLine.position.copy(STATE.earthGroup.position);
            STATE.moonOrbitLine.quaternion.setFromRotationMatrix(_lunarFrame.makeBasis(radial, pole, back));
        }
    }

    // 公转全景下高亮当前所处节气标签
    if (STATE.solarTermSprites.length) {
        const curTerm = getCurrentSolarTerm(solarLongitudeDeg(STATE.simTime));
        for (const sp of STATE.solarTermSprites) {
            const active = STATE.axialTiltOn && sp.userData.termName === curTerm;
            sp.material.opacity = active ? 1 : sp.userData.baseOpacity * 0.85;
            sp.userData.active = active;
        }
    }
}

// 更新城市标签投影（优先保留当前选中城市，避免被邻近城市遮挡隐藏）
function updateCityLabels() {
    const placed = [];
    const isClose = STATE.currentViewMode === 'earth';
    const camera = STATE.camera;
    const ordered = STATE.cityElements.slice().sort((a, b) =>
        (b.city === STATE.infoCity ? 1 : 0) - (a.city === STATE.infoCity ? 1 : 0)
    );
    for (const city of ordered) {
        const isActive = city.city === STATE.infoCity;
        city.label.classList.toggle('active', isActive);
        const point = STATE.earth.localToWorld(_tmpVec.copy(city.localPos));
        const normal = _tmpVec2.copy(point).sub(STATE.earthGroup.position).normalize();
        const facing = normal.dot(_tmpVec3.copy(camera.position).sub(point).normalize());
        const projected = point.project(camera);
        const x = (0.5 + projected.x * 0.5) * innerWidth;
        const y = (0.5 - projected.y * 0.5) * innerHeight;
        const overlaps = placed.some(btn => Math.abs(x - btn.x) < 42 && Math.abs(y - btn.y) < 19);
        const show = isClose && facing > 0.10 && projected.z < 1 && !overlaps;
        city.label.hidden = !show;
        if (show) {
            city.label.style.left = x + 'px';
            city.label.style.top = y + 'px';
            placed.push({x, y});
        }
    }
}

// 相机跟随：地球视角跟地球；地面视角站在城市表面
function updateCameraFollow() {
    if (STATE.currentViewMode === 'earth' && STATE.earthGroup) {
        const offset = _tmpVec.copy(STATE.camera.position).sub(STATE.controls.target);
        STATE.controls.target.copy(STATE.earthGroup.position);
        STATE.camera.position.copy(STATE.controls.target).add(offset);
    } else if (STATE.currentViewMode === 'ground' && STATE.ground && STATE.ground.camLocalPos) {
        // 相机与地面组刚性共转：相机/注视点保存在组的局部坐标系中，
        // 每帧用组的最新世界矩阵还原 → 地球自转时相机精确跟着转
        STATE.camera.up.set(0, 1, 0).transformDirection(STATE.ground.group.matrixWorld);
        STATE.camera.position.copy(STATE.ground.camLocalPos)
            .applyMatrix4(STATE.ground.group.matrixWorld);
        STATE.controls.target.copy(STATE.ground.tgtLocalPos)
            .applyMatrix4(STATE.ground.group.matrixWorld);
    }
}

// 月球高度角/方位角（当地水平坐标；与 3D 月球同模型，保证标记与月球网格重合）
function moonAltAz(t, lat, lonDeg, eps) {
    const moon = lunarPosition(t);
    const lamTrue = THREE.MathUtils.degToRad(moon.lon);
    const beta = THREE.MathUtils.degToRad(moon.lat);

    // 黄赤道转换
    const decl = Math.asin(
        Math.sin(beta) * Math.cos(eps) + Math.cos(beta) * Math.sin(eps) * Math.sin(lamTrue));
    const raM = Math.atan2(
        Math.sin(lamTrue) * Math.cos(eps) - Math.tan(beta) * Math.sin(eps),
        Math.cos(lamTrue));
    const sunLonRad = calculateOrbitAngle(t);
    const raS = Math.atan2(Math.sin(sunLonRad) * Math.cos(eps), Math.cos(sunLonRad));

    // 与日弧使用同一真太阳时角（含 120°E 经差与均时差）
    const H = solarHourAngleRad(t, lonDeg) + (raS - raM);

    const sinAlt = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H);
    const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
    const az = Math.atan2(Math.sin(H),
        Math.cos(H) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat)) + Math.PI;
    return { alt: alt, az: az };
}

// Horizontal solar coordinates in the city's east, up, south frame. A continuous
// hour-angle interval handles midnight wrap and both polar limits without a seam.
function sampleSolarArc(arc, latitude, declination, daylight, radius) {
    const sd = Math.sin(declination), cd = Math.cos(declination);
    const sl = Math.sin(latitude), cl = Math.cos(latitude);
    const limit = (Math.sin(-0.0145) - sl * sd) / Math.max(1e-12, cl * cd);
    const sunset = Math.acos(THREE.MathUtils.clamp(limit, -1, 1));
    const start = daylight ? -sunset : sunset;
    const end = daylight ? sunset : 2 * Math.PI - sunset;
    const pos = arc.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const hour = start + (end - start) * i / (pos.count - 1);
        const meridian = cd * Math.cos(hour);
        pos.setXYZ(i, -radius * cd * Math.sin(hour), radius * (sl * sd + cl * meridian),
            radius * (sl * meridian - cl * sd));
    }
    pos.needsUpdate = true;
    arc.geometry.setDrawRange(0, end - start < 1e-8 ? 0 : pos.count);
    if (arc.material.isLineDashedMaterial) arc.computeLineDistances();
    arc.geometry.computeBoundingSphere();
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

    // 地面模式下：太阳/月球网格每帧按弧线公式方向精确放置（以城市为基准点），
    // 保证天上只有一个太阳/月亮且正好落在弧线上；退出地面视角时恢复（ui.js）
    const q = _tmpQuat;
    g.group.getWorldQuaternion(q);
    const cityW = _tmpVec3;
    g.group.getWorldPosition(cityW);

    const R = 48;
    const dayStart = Math.floor((STATE.simTime + 8 * 3600000) / 86400000) * 86400000 - 8 * 3600000;
    const eps = STATE.earthGroup.rotation.x;
    if (dayStart !== g.trackDate || g.trackCity !== city || g.trackTilt !== STATE.axialTiltOn) {
        g.trackDate = dayStart;
        g.trackCity = city;
        g.trackTilt = STATE.axialTiltOn;
        const n = g.arcPoints;
        sampleSolarArc(g.arcDay, lat, decl, true, R);
        sampleSolarArc(g.arcNight, lat, decl, false, R);
        for (const [index, solstice] of [eps, -eps].entries()) {
            sampleSolarArc(g.solstices[index], lat, solstice, true, R);
            // Coincident reference and current-day paths need only a single stroke.
            g.solstices[index].visible = STATE.axialTiltOn && Math.abs(solstice - decl) > 0.005;
        }

        // Sample the Moon on the same Beijing calendar day as the time readout.
        const posMoon = g.moonArc.geometry.attributes.position;
        let nMoon = 0;

        for (let i = 0; i < n; i++) {
            const t = dayStart + (i / (n - 1)) * 24 * 3600000;
            const ma = moonAltAz(t, lat, city.lon, eps);
            posMoon.setXYZ(nMoon++,
                Math.cos(ma.alt) * Math.sin(ma.az) * R,
                Math.sin(ma.alt) * R,
                -Math.cos(ma.alt) * Math.cos(ma.az) * R);
        }
        posMoon.needsUpdate = true;
        g.moonArc.geometry.setDrawRange(0, nMoon);
        g.moonArc.computeLineDistances();
        g.moonArc.geometry.computeBoundingSphere();

    }

    // 当前太阳位置（与面板日出日落一致：含 120°E 经差与均时差）
    const H = solarHourAngleRad(STATE.simTime, city.lon);
    const sinAlt = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H);
    const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
    const az = Math.atan2(Math.sin(H),
        Math.cos(H) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat)) + Math.PI;
    // 太阳局部方向（供天空着色器与白天月面大气补偿共用）
    const sunDirLocal = _tmpVec4.set(
        Math.cos(alt) * Math.sin(az),
        Math.sin(alt),
        -Math.cos(alt) * Math.cos(az));
    g.sky.material.uniforms.localSun.value.copy(sunDirLocal);

    // 月球网格放到月弧公式方向，并按当前天空散射光补偿月面暗部
    const maNow = moonAltAz(STATE.simTime, lat, city.lon, eps);
    const moonDirLocal = _tmpVec5.set(
        Math.cos(maNow.alt) * Math.sin(maNow.az),
        Math.sin(maNow.alt),
        -Math.cos(maNow.alt) * Math.cos(maNow.az));
    const [sr, sg, sb] = groundSkyScatterRGB(moonDirLocal.y, moonDirLocal.dot(sunDirLocal), sunDirLocal.y);
    STATE.moon.material.emissive.setRGB(sr, sg, sb);
    const moonDirW = _tmpVec2.copy(moonDirLocal).applyQuaternion(q);
    STATE.moon.position.copy(cityW).addScaledVector(moonDirW, 120);

    // 太阳网格放到日弧公式方向（视觉与弧线完全重合）
    const sunDirW = _tmpVec.copy(sunDirLocal).applyQuaternion(q);
    STATE.moon.material.uniforms.sunDirection.value.copy(sunDirW);
    STATE.sun.position.copy(cityW).addScaledVector(sunDirW, 190);
    STATE.sunLight.position.copy(STATE.sun.position);
}

// ======== 主循环 ========
const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
export function animate() {
    if (STATE.renderer.getContext().isContextLost()) return;
    requestAnimationFrame(animate);

    // 时间流逝
    const realNow = Date.now();
    let realElapsed = realNow - STATE.lastRealTime;
    realElapsed = Math.max(0, Math.min(2000, realElapsed));
    STATE.lastRealTime = realNow;

    if (!STATE.paused) {
        STATE.simTime += realElapsed * SPEED_LEVELS[STATE.currentSpeedIndex];
        if (!reducedMotion?.matches) {
            const pulse = STATE.sun.material.uniforms.pulse;
            pulse.value = (pulse.value + Math.min(realElapsed,100)*.00046) % (Math.PI*2);
        }
        updateEarthPosition();
        updateTimeDisplay();
        // 信息面板每 3 帧更新（降低 DOM 操作频率）
        if (STATE.frameCount % 3 === 0) {
            updateInfoPanel();
        }
    }

    // 相机跟随
    updateCameraFollow();

    // 地面视角太阳弧线
    updateGroundArc();

    // Keep text readable across the full depth of the tilted orbit, including
    // at the far edge on a portrait screen. Raycasting uses this same scale.
    if (STATE.currentViewMode === 'sun') {
        const pixel = 2 * Math.tan(THREE.MathUtils.degToRad(STATE.camera.fov / 2)) / window.innerHeight;
        const compact = window.innerWidth < 600;
        for (const sp of STATE.solarTermSprites) {
            const font = sp.userData.isMain ? (compact ? 14 : 17) : (compact ? 11 : 13);
            const unit = pixel * (font + (sp.userData.active ? 2 : 0)) / 44;
            sp.scale.set(132*unit,84*unit,1);
        }
    }

    // 标签投影（每 3 帧）
    if (STATE.frameCount % 3 === 0) {
        updateCityLabels();
    }

    STATE.controls.update();

    // 地面视角：把 OrbitControls 拖动/缩放的结果存回地面组局部系，
    // 实现"拖动=原地转头"且相机始终固定在地表
    if (STATE.currentViewMode === 'ground' && STATE.ground && STATE.ground.camLocalPos) {
        STATE.ground.camLocalPos.copy(
            STATE.ground.group.worldToLocal(_tmpVec4.copy(STATE.camera.position)));
        STATE.ground.tgtLocalPos.copy(
            STATE.ground.group.worldToLocal(_tmpVec5.copy(STATE.controls.target)));
    }

    STATE.renderer.render(STATE.scene, STATE.camera);
    STATE.frameCount++;
}
