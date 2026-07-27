// 主循环：时间推进 → 地球位置/自转 → 月球 → 晨昏线 → 相机跟随 → 标签投影 → 渲染

import * as THREE from 'three';
import { STATE, SPEED_LEVELS, ORBIT_RADIUS, MOON_ORBIT_RADIUS, EARTH_RADIUS, BEIJING_LON_RAD, BEIJING_LAT } from './state.js';
import { calculateOrbitAngle, calculateMoonPhase, updateTimeDisplay, updateInfoPanel } from './astronomy.js';

// 更新地球轨道位置 + 自转 + 月球 + 晨昏线
export function updateEarthPosition() {
    const orbitAngle = calculateOrbitAngle(STATE.simTime);

    // 椭圆轨道
    const e = 0.0167;
    const a = ORBIT_RADIUS;
    const r = a * (1 - e * e) / (1 + e * Math.cos(orbitAngle));
    const x = Math.cos(orbitAngle) * r;
    const z = -Math.sin(orbitAngle) * r;

    STATE.earthGroup.position.set(x, 0, z);
    // 立即更新世界矩阵（月球位置计算依赖它）
    STATE.earthGroup.updateMatrixWorld(true);

    // 地球自转（根据北京时间）
    const d = new Date(STATE.simTime);
    const beijingHour = (d.getUTCHours() + 8 + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600) % 24;
    const toSun = Math.atan2(-x, -z);
    const rotationFromNoon = (beijingHour - 12) * Math.PI / 12;
    STATE.earth.rotation.y = toSun + rotationFromNoon - BEIJING_LON_RAD;

    // 更新晨昏线 shader uniform（世界空间中太阳方向）
    const sunDir = new THREE.Vector3(-x, 0, -z).normalize();
    STATE.earth.material.uniforms.sunDirection.value.copy(sunDir);

    // 月球位置
    if (STATE.moon) {
        const moonPhase = calculateMoonPhase(STATE.simTime);
        const sunLongitude = orbitAngle + Math.PI;
        const moonAngle = sunLongitude + moonPhase * 2 * Math.PI;

        const moonLocalX = Math.cos(moonAngle) * MOON_ORBIT_RADIUS;
        const moonLocalZ = -Math.sin(moonAngle) * MOON_ORBIT_RADIUS;
        const moonWorldPos = new THREE.Vector3(moonLocalX, 0, moonLocalZ);
        moonWorldPos.applyMatrix4(STATE.earthGroup.matrixWorld);
        STATE.moon.position.copy(moonWorldPos);

        // 月球轨道线跟随地球
        if (STATE.moonOrbitLine) {
            STATE.moonOrbitLine.position.set(x, 0, z);
        }
    }
}

// 更新城市标签投影
function updateCityLabels() {
    const camPos = STATE.camera.position;

    STATE.cityElements.forEach(function (city) {
        // 城市世界坐标
        const worldPos = city.localPos.clone();
        STATE.earth.localToWorld(worldPos);

        // 判断是否在地球面向相机的一侧
        const earthWorldPos = new THREE.Vector3();
        STATE.earth.getWorldPosition(earthWorldPos);
        const toCamera = camPos.clone().sub(earthWorldPos).normalize();
        const surfaceNormal = worldPos.clone().sub(earthWorldPos).normalize();
        const dot = surfaceNormal.dot(toCamera);

        if (dot > 0.15) {
            const projected = worldPos.clone().project(STATE.camera);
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

// 地球视角相机跟随
function updateCameraFollow() {
    if (STATE.currentViewMode === 'earth' && STATE.earthGroup) {
        const earthWorldPos = STATE.earthGroup.position.clone();
        const offset = STATE.camera.position.clone().sub(STATE.controls.target);
        STATE.controls.target.lerp(earthWorldPos, 0.1);
        STATE.camera.position.copy(STATE.controls.target).add(offset);
    }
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

    // 标签投影（每 3 帧）
    if (STATE.frameCount % 3 === 0) {
        updateCityLabels();
    }

    STATE.controls.update();
    STATE.renderer.render(STATE.scene, STATE.camera);
    STATE.frameCount++;
}
