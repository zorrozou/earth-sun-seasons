// 入口：初始化场景 → 创建天体 → 绑定 UI → 启动主循环

import * as THREE from 'three';
import { OrbitControls } from '../lib/OrbitControls.module.js';
import { STATE } from './state.js';
import { updateTimeDisplay } from './astronomy.js';
import { createSun, createOrbit, createEarth, createMoon, createSolarTermLabels, createGroundView } from './bodies.js';
import { updateEarthPosition, animate } from './animate.js';
import { initUI, applyUrlParams, setViewMode, frameSunOverview } from './ui.js';

function main() {
    try {
        // 时间显示先刷一遍
        updateTimeDisplay();

        // ---- 纹理加载管理器：全部贴图就绪前保持"加载中"提示 ----
        const manager = new THREE.LoadingManager();
        const loading = document.getElementById('loading');
        manager.onLoad = function () {
            if (loading) loading.style.display = 'none';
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
        STATE.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 5000);
        frameSunOverview();

        // ---- 渲染器 ----
        STATE.renderer = new THREE.WebGLRenderer({ antialias: true });
        STATE.renderer.setSize(window.innerWidth, window.innerHeight);
        STATE.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        document.getElementById('canvas-container').appendChild(STATE.renderer.domElement);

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
            const sr = 2000 + Math.random() * 3000;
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

        // ---- URL 分享参数（先解析时间/速率，视角等场景就绪后应用）----
        const urlView = applyUrlParams();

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
        const loading = document.getElementById('loading');
        if (loading) {
            loading.textContent = '错误: ' + e.message;
            loading.style.color = '#ff6b6b';
        }
        console.error(e);
    }
}

main();
