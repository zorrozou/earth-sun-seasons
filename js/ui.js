// UI 控件 / 键盘 / 点击事件 / 视角切换 / 分享链接 / 截图 / 自定义城市 / 节气详情

import * as THREE from 'three';
import { STATE, SPEED_LEVELS, SPEED_LABELS, CITIES, AXIAL_TILT_RAD, SOLAR_TERMS } from './state.js';
import {
    getTermDate, updateTimeDisplay, updateInfoPanel, formatBeijing,
    calculateOrbitAngle, calculateSunLatitude, calculateDayLength, noonSunAltitude,
} from './astronomy.js';
import { updateEarthPosition } from './animate.js';
import { addCityMarker, removeCityMarker, orientGroundView } from './bodies.js';

const CUSTOM_CITIES_KEY = 'ess-custom-cities-v1';

// ======== 视角切换 ========
export function frameSunOverview() {
    // Preserve the whole orbit on narrow displays, where the horizontal FOV is smaller.
    const scale = 1 / Math.min(1, STATE.camera.aspect);
    STATE.camera.position.set(250, 150, 250).multiplyScalar(scale);
}

function setViewMode(mode, share = true) {
    STATE.currentViewMode = mode;
    const viewEl = document.getElementById('view-mode');
    const groundMode = mode === 'ground';
    document.querySelectorAll('[data-view]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.view === mode));
    });
    STATE.earth.material.visible = !groundMode;
    STATE.clouds.visible = !groundMode;
    STATE.atmosphere.visible = !groundMode;
    STATE.guides.visible = !groundMode;
    STATE.orbit.visible = mode === 'sun';
    STATE.moonOrbitLine.visible = !groundMode;
    STATE.solarTermSprites.forEach(sprite => { sprite.visible = mode === 'sun'; });
    STATE.camera.up.set(0, 1, 0);
    document.querySelectorAll('[data-key]').forEach(key => {
        key.hidden = key.dataset.key !== mode;
    });

    // A wide field keeps the horizon and the noon sun in one frame.
    STATE.camera.fov = (mode === 'ground') ? 96 : 60;
    STATE.camera.updateProjectionMatrix();

    // 离开地面视角时隐藏地面组，并恢复月球到正常轨道位置（地面模式会将其拉远）
    if (STATE.ground) STATE.ground.group.visible = (mode === 'ground');
    STATE.groundMode = (mode === 'ground');
    if (mode !== 'ground') {
        updateEarthPosition();
        STATE.controls.enablePan = true;
        STATE.sunLight.position.set(0, 0, 0);
        STATE.sun.position.set(0, 0, 0); // 恢复太阳到场景原点（地面模式会将其移出）
    }

    if (mode === 'sun') {
        frameSunOverview();
        STATE.controls.target.set(0, 0, 0);
        if (viewEl) viewEl.textContent = '太阳视角';
    } else if (mode === 'earth') {
        const earthPos = STATE.earthGroup.position.clone();
        const offset = STATE.earth.material.uniforms.sunDirection.value.clone();
        offset.applyAxisAngle(STATE.camera.up, 0.96);
        offset.y += 0.32;
        const framing = 53 / Math.min(1, STATE.camera.aspect * 1.47);
        STATE.camera.position.copy(earthPos).add(offset.setLength(framing));
        STATE.controls.target.copy(earthPos);
        if (viewEl) viewEl.textContent = '地球视角';
    } else if (mode === 'ground') {
        orientGroundView(STATE.infoCity);
        const g = STATE.ground.group;
        // 相机望向正午太阳所在方位：北半球看南，南半球看北，热带随直射点
        const sunLat = calculateSunLatitude(calculateOrbitAngle(STATE.simTime), STATE.simTime);
        const lookAz = (STATE.infoCity.lat >= sunLat) ? Math.PI : 0;
        STATE.ground.lookAz = lookAz;
        // 相机注视点对准"正午太阳"方向（太阳弧最高点在视野中心附近）
        const noonAlt = Math.max(10 * Math.PI / 180,
            Math.min(89 * Math.PI / 180,
                (90 - Math.abs(STATE.infoCity.lat - sunLat)) * Math.PI / 180));
        // On portrait screens keep the Sun below the toolbar and the horizon above
        // the playback dock. Higher noon altitudes need a wider lens.
        const narrow = STATE.camera.aspect < 0.85;
        if (narrow) {
            STATE.camera.fov = THREE.MathUtils.clamp(13 + 1.4 * THREE.MathUtils.radToDeg(noonAlt), 96, 132);
            STATE.camera.updateProjectionMatrix();
        }
        const aimAlt = narrow ? Math.min(THREE.MathUtils.degToRad(54), noonAlt * 0.67) : noonAlt * 0.46;
        // The eye and daily paths have the same local origin, eliminating teaching-diagram parallax.
        const camLocal = new THREE.Vector3(0, 0.09, 0);
        const lookDir = new THREE.Vector3(
            Math.cos(aimAlt) * Math.sin(lookAz),
            Math.sin(aimAlt),
            -Math.cos(aimAlt) * Math.cos(lookAz));
        const tgtLocal = camLocal.clone().addScaledVector(lookDir, 8);
        STATE.ground.tgtLocal = tgtLocal.clone();
        STATE.ground.tgtLocalPos = tgtLocal.clone();
        STATE.ground.camLocalPos = camLocal.clone();
        const camWorld = g.localToWorld(camLocal.clone());
        const tgtWorld = g.localToWorld(tgtLocal.clone());
        STATE.camera.position.copy(camWorld);
        STATE.controls.target.copy(tgtWorld);
        STATE.controls.enablePan = false; // 地面视角禁用平移，防止漂离地面点
        if (viewEl) viewEl.textContent = '地面视角(' + STATE.infoCity.name + ')';
    }
    if (share) updateShareUrl();
}

// ======== 分享链接（?t=时间戳&v=视角&s=速率档）========
function updateShareUrl() {
    const p = '?t=' + Math.round(STATE.simTime)
            + '&v=' + STATE.currentViewMode
            + '&s=' + STATE.currentSpeedIndex;
    try { history.replaceState(null, '', p); } catch (e) { /* file:// 等场景忽略 */ }
}

// 供 main.js 调用：解析 URL 参数
export function applyUrlParams() {
    const q = new URLSearchParams(location.search);
    const t = parseInt(q.get('t'));
    if (t && t > 946684800000 && t < 4102444800000) STATE.simTime = t; // 2000~2100
    const s = parseInt(q.get('s'));
    if (!isNaN(s)) STATE.currentSpeedIndex = Math.max(0, Math.min(SPEED_LEVELS.length - 1, s));
    return q.get('v'); // 由调用方在场景就绪后 setViewMode
}

// ======== 截图 ========
function takeScreenshot() {
    STATE.renderer.render(STATE.scene, STATE.camera); // 同步重渲一帧再取图
    const f = formatBeijing(STATE.simTime);
    const name = '四季演示-' + f.date + '-' + f.time.replace(/:/g, '') + '.png';
    STATE.renderer.domElement.toBlob(function (blob) {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        document.body.appendChild(a);
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(function () {
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }, 2000);
    }, 'image/png');
}

// ======== 节气详情卡片 ========
function showTermCard(termData) {
    const card = document.getElementById('term-card');
    if (!card) return;
    const year = new Date(STATE.simTime).getFullYear();
    const date = getTermDate(year, termData.angle);
    const f = formatBeijing(date.getTime());

    const orbitAngle = calculateOrbitAngle(date.getTime());
    const sunLat = calculateSunLatitude(orbitAngle, date.getTime());
    const city = STATE.infoCity;
    const dl = calculateDayLength(sunLat, city.lat, city.lon);
    const dlText = dl.polar ? (dl.polar === 'day' ? '极昼' : '极夜') : dl.dayHours.toFixed(1) + '小时';

    const nameEl = document.getElementById('term-card-name');
    if (nameEl) nameEl.textContent = termData.termName;
    nameEl.style.color = SOLAR_TERMS[termData.termIdx].color;

    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('term-card-date', f.date + ' ' + f.time.slice(0, 5));
    set('term-card-sunlat', sunLat.toFixed(2) + '°');
    set('term-card-daylen', dlText + '（' + city.name + '）');
    set('term-card-noon', noonSunAltitude(sunLat, city.lat).toFixed(1) + '°');
    card.classList.add('show');
}

function hideTermCard() {
    const card = document.getElementById('term-card');
    if (card) card.classList.remove('show');
}

// ======== 自定义城市 ========
function loadCustomCities() {
    try {
        const list = JSON.parse(localStorage.getItem(CUSTOM_CITIES_KEY) || '[]');
        list.forEach(function (c) {
            const city = { name: c.name, lat: c.lat, lon: c.lon, color: 0x66FF66, custom: true };
            CITIES.push(city);
            addCityMarker(city);
        });
    } catch (e) { /* 损坏数据忽略 */ }
}

function saveCustomCities() {
    const customs = CITIES.filter(function (c) { return c.custom; })
        .map(function (c) { return { name: c.name, lat: c.lat, lon: c.lon }; });
    try { localStorage.setItem(CUSTOM_CITIES_KEY, JSON.stringify(customs)); } catch (e) { /* 隐私模式忽略 */ }
}

function addCustomCity() {
    const nameEl = document.getElementById('city-name-input');
    const latEl = document.getElementById('city-lat-input');
    const lonEl = document.getElementById('city-lon-input');
    const name = (nameEl.value || '').trim().slice(0, 10);
    const lat = parseFloat(latEl.value);
    const lon = parseFloat(lonEl.value);
    const msg = document.getElementById('city-add-msg');

    if (!name || isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
        if (msg) { msg.textContent = '请填写名称和合法的经纬度（纬度 -90~90，经度 -180~180）'; msg.style.color = '#ff6b6b'; }
        return;
    }
    const city = { name: name, lat: lat, lon: lon, color: 0x66FF66, custom: true };
    CITIES.push(city);
    addCityMarker(city);
    saveCustomCities();
    STATE.infoCity = city; // 立刻展示该城市数据
    updateInfoPanel();
    if (msg) { msg.textContent = '已添加：' + name + '（点击标记可查看数据）'; msg.style.color = '#90EE90'; }
    nameEl.value = ''; latEl.value = ''; lonEl.value = '';
}

function clearCustomCities() {
    for (let i = STATE.cityElements.length - 1; i >= 0; i--) {
        const entry = STATE.cityElements[i];
        if (entry.city.custom) {
            removeCityMarker(entry);
            STATE.cityElements.splice(i, 1);
        }
    }
    for (let i = CITIES.length - 1; i >= 0; i--) {
        if (CITIES[i].custom) CITIES.splice(i, 1);
    }
    if (STATE.infoCity.custom) STATE.infoCity = CITIES[0];
    saveCustomCities();
    updateInfoPanel();
    const msg = document.getElementById('city-add-msg');
    if (msg) { msg.textContent = '已清除全部自定义城市'; msg.style.color = 'rgba(255,255,255,0.6)'; }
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
            updateShareUrl();
        });
        updateSpeedDisplay();
    }

    // ---- 暂停/继续 ----
    function togglePause() {
        STATE.paused = !STATE.paused;
        if (pb) pb.textContent = STATE.paused ? '▶ 继续' : '⏸ 暂停';
        STATE.lastRealTime = Date.now();
    }
    const pb = document.getElementById('pause-btn');
    if (pb) pb.addEventListener('click', togglePause);

    // ---- 地轴倾角开关（四季成因对照实验）----
    const tiltBtn = document.getElementById('tilt-btn');
    if (tiltBtn) {
        tiltBtn.addEventListener('click', function () {
            STATE.axialTiltOn = !STATE.axialTiltOn;
            STATE.earthGroup.rotation.x = STATE.axialTiltOn ? AXIAL_TILT_RAD : 0;
            tiltBtn.textContent = STATE.axialTiltOn ? '地轴倾斜' : '地轴直立';
            tiltBtn.setAttribute('aria-pressed', String(STATE.axialTiltOn));
            updateEarthPosition();
            updateInfoPanel();
        });
    }

    // ---- 晨昏线开关 ----
    const termBtn = document.getElementById('terminator-btn');
    if (termBtn) {
        termBtn.addEventListener('click', function () {
            STATE.showTerminator = !STATE.showTerminator;
            termBtn.textContent = STATE.showTerminator ? '晨昏线开' : '晨昏线关';
            termBtn.setAttribute('aria-pressed', String(STATE.showTerminator));
            updateEarthPosition();
        });
    }

    document.querySelectorAll('[data-view]').forEach(button => {
        button.addEventListener('click', () => setViewMode(button.dataset.view));
    });

    // ---- 截图按钮 ----
    const shotBtn = document.getElementById('screenshot-btn');
    if (shotBtn) shotBtn.addEventListener('click', takeScreenshot);

    // ---- 调整时间 ----
    const adjustBtn = document.getElementById('adjust-btn');
    const timeAdjust = document.getElementById('time-adjust');

    if (adjustBtn && timeAdjust) {
        adjustBtn.addEventListener('click', function () {
            timeAdjust.classList.toggle('show');
            if (timeAdjust.classList.contains('show')) {
                const f = formatBeijing(STATE.simTime);
                const ymd = f.date.split('-');
                const hms = f.time.split(':');
                document.getElementById('year-input').value = ymd[0];
                document.getElementById('month-input').value = parseInt(ymd[1]);
                document.getElementById('day-input').value = parseInt(ymd[2]);
                document.getElementById('hour-input').value = parseInt(hms[0]);
                document.getElementById('minute-input').value = parseInt(hms[1]);
                document.getElementById('second-input').value = parseInt(hms[2]);
            }
        });
    }

    const applyBtn = document.getElementById('apply-time');
    if (applyBtn) {
        applyBtn.addEventListener('click', function () {
            // 输入一律按北京时间（UTC+8）解释，与面板显示一致
            const year = parseInt(document.getElementById('year-input').value);
            const month = parseInt(document.getElementById('month-input').value) - 1;
            const day = parseInt(document.getElementById('day-input').value);
            const hour = parseInt(document.getElementById('hour-input').value);
            const minute = parseInt(document.getElementById('minute-input').value);
            const second = parseInt(document.getElementById('second-input').value);
            STATE.simTime = Date.UTC(year, month, day, hour - 8, minute, second);
            STATE.lastRealTime = Date.now();
            updateEarthPosition();
            updateTimeDisplay();
            updateInfoPanel();
            updateShareUrl();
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
            updateShareUrl();
        });
    }

    // ---- 自定义城市面板 ----
    const cityBtn = document.getElementById('city-btn');
    const cityPanel = document.getElementById('city-add');
    if (cityBtn && cityPanel) {
        cityBtn.addEventListener('click', function () {
            cityPanel.classList.toggle('show');
        });
    }
    const cityAddBtn = document.getElementById('city-add-btn');
    if (cityAddBtn) cityAddBtn.addEventListener('click', addCustomCity);
    const cityClearBtn = document.getElementById('city-clear-btn');
    if (cityClearBtn) cityClearBtn.addEventListener('click', clearCustomCities);

    // ---- 节气卡片关闭 ----
    const termClose = document.getElementById('term-card-close');
    if (termClose) termClose.addEventListener('click', hideTermCard);

    // ---- 键盘 ----
    document.addEventListener('keydown', function (e) {
        if (e.code !== 'Escape' && e.target.closest?.('input, select, button, summary, a, textarea, [contenteditable="true"]')) return;
        if (e.code === 'Space') {
            e.preventDefault();
            togglePause();
        }
        if (e.code === 'ArrowRight' || e.code === 'Equal' || e.code === 'NumpadAdd') {
            STATE.currentSpeedIndex = Math.min(STATE.currentSpeedIndex + 1, SPEED_LEVELS.length - 1);
            updateSpeedDisplay();
            updateShareUrl();
        }
        if (e.code === 'ArrowLeft' || e.code === 'Minus' || e.code === 'NumpadSubtract') {
            STATE.currentSpeedIndex = Math.max(STATE.currentSpeedIndex - 1, 0);
            updateSpeedDisplay();
            updateShareUrl();
        }
        if (e.code === 'KeyR') {
            STATE.simTime = Date.now();
            STATE.lastRealTime = Date.now();
            updateEarthPosition();
            updateTimeDisplay();
            updateInfoPanel();
            updateShareUrl();
        }
        if (e.code === 'Escape') {
            if (timeAdjust) timeAdjust.classList.remove('show');
            if (cityPanel) cityPanel.classList.remove('show');
            hideTermCard();
            if (STATE.currentViewMode !== 'sun') setViewMode('sun');
        }
    });

    // ---- resize 防抖 ----
    let resizeTimer = null;
    window.addEventListener('resize', function () {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
            const oldAspect = STATE.camera.aspect;
            STATE.camera.aspect = window.innerWidth / window.innerHeight;
            STATE.controls.maxDistance = 800 / Math.min(1, STATE.camera.aspect);
            if (STATE.currentViewMode === 'sun') {
                const factor = Math.min(1, oldAspect) / Math.min(1, STATE.camera.aspect);
                STATE.camera.position.sub(STATE.controls.target).multiplyScalar(factor).add(STATE.controls.target);
            }
            STATE.camera.updateProjectionMatrix();
            STATE.renderer.setSize(window.innerWidth, window.innerHeight);
        }, 150);
    });

    // ---- 点击检测（天体 + 城市标记 + 节气标签）----
    // 区分点击与拖拽：浏览器在拖拽松手后也会派发 click，
    // 导致拖动视角时误触视角切换/节气跳转（视角"跳回初始位置"、时间"错乱"）。
    // 按下与抬起位移超过 7px 判定为拖拽，不触发拾取。
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    let pickDownX = 0, pickDownY = 0;

    STATE.renderer.domElement.addEventListener('pointerdown', function (event) {
        pickDownX = event.clientX;
        pickDownY = event.clientY;
    });

    STATE.renderer.domElement.addEventListener('pointerup', function (event) {
        const pdx = event.clientX - pickDownX;
        const pdy = event.clientY - pickDownY;
        if (pdx * pdx + pdy * pdy > 49) return; // 拖拽旋转，忽略

        mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
        mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
        raycaster.setFromCamera(mouse, STATE.camera);

        // 城市标记优先（小目标，优先命中）
        const cityMeshes = STATE.cityElements.map(function (c) { return c.marker; });
        const cityHits = STATE.currentViewMode === 'earth' ? raycaster.intersectObjects(cityMeshes) : [];
        const globeHit = cityHits.length && raycaster.intersectObject(STATE.earth, false)[0];
        if (cityHits.length && (!globeHit || cityHits[0].distance < globeHit.distance)) {
            const city = cityHits[0].object.userData.city;
            if (city) {
                STATE.infoCity = city;
                updateInfoPanel();
                if (STATE.currentViewMode === 'ground') setViewMode('ground'); // 重新定位地面视角
                return;
            }
        }

        // 检测天体
        const bodyIntersects = raycaster.intersectObjects(STATE.groundMode ? [STATE.sun] : [STATE.earth, STATE.sun], false);
        if (bodyIntersects.length > 0) {
            let obj = bodyIntersects[0].object;
            while (obj && obj !== STATE.earth && obj !== STATE.sun) obj = obj.parent;
            if (obj === STATE.earth) setViewMode('earth');
            else if (obj === STATE.sun) setViewMode('sun');
            return;
        }

        // 检测节气标签：跳转到该节气 + 展示详情卡片
        const termIntersects = STATE.currentViewMode === 'sun' ? raycaster.intersectObjects(STATE.solarTermSprites) : [];
        if (termIntersects.length > 0) {
            const termData = termIntersects[0].object.userData;
            const year = new Date(STATE.simTime).getFullYear();
            const targetDate = getTermDate(year, termData.angle);
            STATE.simTime = targetDate.getTime();
            STATE.lastRealTime = Date.now();
            updateEarthPosition();
            updateTimeDisplay();
            updateInfoPanel();
            showTermCard(termData);
            updateShareUrl();
        }
    });

    // 载入自定义城市
    loadCustomCities();

    // 初始显示
    updateTimeDisplay();
    updateInfoPanel();
}

export { setViewMode };
