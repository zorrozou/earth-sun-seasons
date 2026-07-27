// UI 控件 / 键盘 / 点击事件 / 视角切换

import * as THREE from 'three';
import { STATE, SPEED_LEVELS, SPEED_LABELS } from './state.js';
import { getTermDate, updateTimeDisplay, updateInfoPanel } from './astronomy.js';
import { updateEarthPosition } from './animate.js';

// 视角切换
function setViewMode(mode) {
    STATE.currentViewMode = mode;
    const viewEl = document.getElementById('view-mode');

    if (mode === 'sun') {
        STATE.camera.position.set(250, 150, 250);
        STATE.controls.target.set(0, 0, 0);
        if (viewEl) viewEl.textContent = '太阳视角';
    } else if (mode === 'earth') {
        const earthPos = STATE.earthGroup.position.clone();
        STATE.camera.position.copy(earthPos).add(new THREE.Vector3(0, 50, 80));
        STATE.controls.target.copy(earthPos);
        if (viewEl) viewEl.textContent = '地球视角';
    }
}

// ======== 初始化 UI ========
export function initUI() {
    // ---- 速率滑块 ----
    const speedSlider = document.getElementById('speed-slider');
    const speedValueEl = document.getElementById('speed-value');

    function updateSpeedDisplay() {
        if (speedValueEl) speedValueEl.textContent = SPEED_LABELS[STATE.currentSpeedIndex];
        if (speedSlider) speedSlider.value = STATE.currentSpeedIndex;
    }

    if (speedSlider) {
        speedSlider.addEventListener('input', function () {
            STATE.currentSpeedIndex = parseInt(this.value);
            updateSpeedDisplay();
        });
        updateSpeedDisplay();
    }

    // ---- 暂停按钮 ----
    const pb = document.getElementById('pause-btn');
    if (pb) {
        pb.addEventListener('click', function () {
            STATE.paused = !STATE.paused;
            pb.textContent = STATE.paused ? '▶ 继续' : '⏸ 暂停';
            STATE.lastRealTime = Date.now();
        });
    }

    // ---- 调整时间 ----
    const adjustBtn = document.getElementById('adjust-btn');
    const timeAdjust = document.getElementById('time-adjust');

    if (adjustBtn && timeAdjust) {
        adjustBtn.addEventListener('click', function () {
            timeAdjust.classList.toggle('show');
            if (timeAdjust.classList.contains('show')) {
                const d = new Date(STATE.simTime);
                document.getElementById('year-input').value = d.getFullYear();
                document.getElementById('month-input').value = d.getMonth() + 1;
                document.getElementById('day-input').value = d.getDate();
                document.getElementById('hour-input').value = d.getHours();
                document.getElementById('minute-input').value = d.getMinutes();
                document.getElementById('second-input').value = d.getSeconds();
            }
        });
    }

    const applyBtn = document.getElementById('apply-time');
    if (applyBtn) {
        applyBtn.addEventListener('click', function () {
            const year = parseInt(document.getElementById('year-input').value);
            const month = parseInt(document.getElementById('month-input').value) - 1;
            const day = parseInt(document.getElementById('day-input').value);
            const hour = parseInt(document.getElementById('hour-input').value);
            const minute = parseInt(document.getElementById('minute-input').value);
            const second = parseInt(document.getElementById('second-input').value);
            STATE.simTime = new Date(year, month, day, hour, minute, second).getTime();
            STATE.lastRealTime = Date.now();
            updateEarthPosition();
            updateTimeDisplay();
            updateInfoPanel();
            timeAdjust.classList.remove('show');
        });
    }

    // ---- 重置按钮 ----
    const resetBtn = document.getElementById('reset-btn');
    if (resetBtn) {
        resetBtn.addEventListener('click', function () {
            STATE.simTime = Date.now();
            STATE.lastRealTime = Date.now();
            updateEarthPosition();
            updateTimeDisplay();
            updateInfoPanel();
        });
    }

    // ---- 键盘 ----
    document.addEventListener('keydown', function (e) {
        if (e.code === 'Space') {
            e.preventDefault();
            STATE.paused = !STATE.paused;
            if (pb) pb.textContent = STATE.paused ? '▶ 继续' : '⏸ 暂停';
            STATE.lastRealTime = Date.now();
        }
        if (e.code === 'ArrowRight' || e.code === 'Equal' || e.code === 'NumpadAdd') {
            STATE.currentSpeedIndex = Math.min(STATE.currentSpeedIndex + 1, SPEED_LEVELS.length - 1);
            updateSpeedDisplay();
        }
        if (e.code === 'ArrowLeft' || e.code === 'Minus' || e.code === 'NumpadSubtract') {
            STATE.currentSpeedIndex = Math.max(STATE.currentSpeedIndex - 1, 0);
            updateSpeedDisplay();
        }
        if (e.code === 'KeyR') {
            STATE.simTime = Date.now();
            STATE.lastRealTime = Date.now();
            updateEarthPosition();
            updateTimeDisplay();
            updateInfoPanel();
        }
        if (e.code === 'Escape') {
            if (timeAdjust) timeAdjust.classList.remove('show');
            if (STATE.currentViewMode === 'earth') setViewMode('sun');
        }
    });

    // ---- resize 防抖 ----
    let resizeTimer = null;
    window.addEventListener('resize', function () {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
            STATE.camera.aspect = window.innerWidth / window.innerHeight;
            STATE.camera.updateProjectionMatrix();
            STATE.renderer.setSize(window.innerWidth, window.innerHeight);
        }, 150);
    });

    // ---- 点击检测（天体 + 节气标签）----
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();

    STATE.renderer.domElement.addEventListener('click', function (event) {
        mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
        mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
        raycaster.setFromCamera(mouse, STATE.camera);

        // 检测天体
        const bodyIntersects = raycaster.intersectObjects([STATE.earth, STATE.sun], true);
        if (bodyIntersects.length > 0) {
            let obj = bodyIntersects[0].object;
            while (obj && obj !== STATE.earth && obj !== STATE.sun) obj = obj.parent;
            if (obj === STATE.earth) setViewMode('earth');
            else if (obj === STATE.sun) setViewMode('sun');
            return;
        }

        // 检测节气标签（使用缓存的 sprite 数组）
        const termIntersects = raycaster.intersectObjects(STATE.solarTermSprites);
        if (termIntersects.length > 0) {
            const termData = termIntersects[0].object.userData;
            const year = new Date(STATE.simTime).getFullYear();
            const targetDate = getTermDate(year, termData.angle);
            STATE.simTime = targetDate.getTime();
            STATE.lastRealTime = Date.now();
            updateEarthPosition();
            updateTimeDisplay();
            updateInfoPanel();
        }
    });

    // 初始显示
    updateTimeDisplay();
    updateInfoPanel();
}
