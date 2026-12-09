// 入口：初始化场景 → 创建天体 → 绑定 UI → 启动主循环

import * as THREE from 'three';
import { OrbitControls } from '../lib/OrbitControls.module.js';
import { STATE } from './state.js';
import { calculateOrbitAngle, calculateSunLatitude, formatBeijing, updateInfoPanel, updateTimeDisplay } from './astronomy.js';
import { createSun, createOrbit, createEarth, createMoon, createSolarTermLabels, createGroundView, upgradeMaps } from './bodies.js';
import { updateEarthPosition, animate } from './animate.js';
import { initUI, applyUrlParams, setViewMode, frameSunOverview } from './ui.js';

function main() {
    const urlView = applyUrlParams();
    try {
        // 时间显示先刷一遍
        updateTimeDisplay();

        // 高分辨率贴图不参与首屏就绪，只在相关视角中加载。
        const manager = new THREE.LoadingManager();
        const loading = document.getElementById('loading');
        let previewsReady = false;
        let detailScheduled = false;
        function scheduleDetails() {
            if (!previewsReady || detailScheduled) return;
            detailScheduled = true;
            const upgrade = () => {
                detailScheduled = false;
                if (!document.documentElement.classList.contains('flat-mode')) upgradeMaps(STATE.currentViewMode);
            };
            if ('requestIdleCallback' in window) window.requestIdleCallback(upgrade, { timeout: 1800 });
            else setTimeout(upgrade, 350);
        }
        manager.onLoad = function () {
            if (loading) loading.style.display = 'none';
            previewsReady = true;
            scheduleDetails();
        };
        manager.onError = function (url) {
            console.warn('资源加载失败:', url);
        };
        // 兜底：15 秒后无论是否加载完成都隐藏提示
        setTimeout(function () {
            if (loading) loading.style.display = 'none';
        }, 15000);
        STATE.texLoader = new THREE.TextureLoader(manager);

        // ---- 场景 ----
        STATE.scene = new THREE.Scene();
        STATE.scene.background = new THREE.Color(0x050a10);

        // ---- 相机 ----
        STATE.camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 9000);
        frameSunOverview();

        // ---- 渲染器 ----
        STATE.renderer = new THREE.WebGLRenderer({ antialias: true });
        STATE.renderer.setSize(window.innerWidth, window.innerHeight);
        STATE.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        document.getElementById('canvas-container').appendChild(STATE.renderer.domElement);
        STATE.renderer.domElement.addEventListener('webglcontextlost', showFlatObservation, { once: true });
        window.addEventListener('seasons:view', scheduleDetails);

        // ---- 控制器 ----
        STATE.controls = new OrbitControls(STATE.camera, STATE.renderer.domElement);
        STATE.controls.enableDamping = true;
        STATE.controls.dampingFactor = 0.08;
        STATE.controls.minDistance = 0.5;
        STATE.controls.maxDistance = 800 / Math.min(1, STATE.camera.aspect);

        // ---- 光照 ----
        // r170 物理光照模型：decay=0 不衰减，适合大尺度场景
        STATE.scene.add(new THREE.AmbientLight(0xb3c5dd, 0.08));
        const sunLight = new THREE.PointLight(0xfff9ec, 2.7, 0);
        sunLight.decay = 0;
        sunLight.position.set(0, 0, 0);
        STATE.scene.add(sunLight);
        STATE.sunLight = sunLight;

        // ---- 星空 ----
        const sGeo = new THREE.BufferGeometry();
        const sPos = [];
        const sColors = [];
        for (let i = 0; i < 6000; i++) {
            const sr = 3600 + Math.random() * 3400;
            const st = Math.random() * Math.PI * 2;
            const sp = Math.acos(2 * Math.random() - 1);
            sPos.push(sr * Math.sin(sp) * Math.cos(st), sr * Math.sin(sp) * Math.sin(st), sr * Math.cos(sp));
            const sb = 0.3 + Math.random() * 0.7;
            const cr = Math.random();
            if (cr < 0.1) { sColors.push(0.6 * sb, 0.7 * sb, sb); }
            else if (cr < 0.2) { sColors.push(sb, 0.9 * sb, 0.6 * sb); }
            else { sColors.push(sb, sb, sb); }
        }
        sGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
        sGeo.setAttribute('color', new THREE.Float32BufferAttribute(sColors, 3));
        STATE.scene.add(new THREE.Points(sGeo, new THREE.PointsMaterial({ size: 1, vertexColors: true })));

        // ---- 创建天体 ----
        createSun();
        createOrbit();
        createEarth();
        createMoon();
        createSolarTermLabels();
        createGroundView();

        // ---- 初始化地球位置 ----
        updateEarthPosition();

        // ---- 绑定 UI ----
        initUI();

        // ---- 应用 URL 中的视角 ----
        setViewMode(['sun', 'ground'].includes(urlView) ? urlView : 'earth', false);

        // ---- 启动主循环 ----
        animate();

        // 调试钩子（控制台可用 window.__ess.STATE 检查运行状态）
        window.__ess = { STATE };
    } catch (e) {
        console.error(e);
        showFlatObservation();
    }
}

function showFlatObservation() {
    STATE.paused = true;
    document.documentElement.classList.add('flat-mode');
    document.getElementById('loading').hidden = true;
    document.getElementById('flat-observation').hidden = false;
    document.getElementById('info-panel').open = true;
    document.getElementById('view-mode').textContent = '二维示意';
    const date = formatBeijing(STATE.simTime);
    const latitude = calculateSunLatitude(calculateOrbitAngle(STATE.simTime), STATE.simTime);
    document.getElementById('flat-sun-point').style.setProperty('--sun-position', (50 + latitude / 23.44 * 50) + '%');
    const direction = latitude < 0 ? '南纬' : latitude > 0 ? '北纬' : '赤道';
    const coordinate = latitude === 0 ? direction : direction + Math.abs(latitude).toFixed(2) + '°';
    document.getElementById('flat-caption').textContent = date.date + ' ' + date.time
        + '（北京时间），太阳直射' + coordinate + '。';
    updateInfoPanel();
}

main();
