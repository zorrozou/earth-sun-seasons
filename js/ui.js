// UI 控件 / 键盘 / 点击事件 / 视角切换 / 分享链接 / 截图 / 自定义城市 / 节气详情

import * as THREE from 'three';
import { STATE, SPEED_LEVELS, SPEED_LABELS, CITIES, EARTH_RADIUS, AXIAL_TILT_RAD, SOLAR_TERMS } from './state.js';
import {
    getTermDate, beijingYear, updateTimeDisplay, updateInfoPanel, formatBeijing, formatLatitude,
    calculateOrbitAngle, calculateSunLatitude, calculateDayLength, noonSunAltitude,
} from './astronomy.js';
import { updateEarthPosition } from './animate.js';
import { addCityMarker, removeCityMarker, orientGroundView, latLonToVec3 } from './bodies.js';

const CUSTOM_CITIES_KEY = 'ess-custom-cities-v1';

// ======== 视角切换 ========
// Frame the outer label ring as well as the orbit, leaving room for the
// two characters at each edge. Keep relative user zoom across resizes.
let framedDistance = 0;
function overviewDistance() {
    const width = window.innerWidth, height = window.innerHeight;
    const sidePanels = width > 1080 ? 640 : 38;
    const usableWidth = Math.max(250, width - sidePanels);
    // 55° lens, ~38° camera elevation, labels at a radius of 376.
    const toPixels = height / (2 * Math.tan(THREE.MathUtils.degToRad(55/2)));
    const horizontal = Math.hypot(305, 2 * 380 * toPixels / usableWidth);
    const vertical = 310 + 248 * toPixels / Math.max(110, height/2 - 125);
    return Math.max(horizontal, vertical);
}
export function frameSunOverview() {
    framedDistance = overviewDistance();
    STATE.camera.position.set(420, 460, 420).setLength(framedDistance);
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

    // A wide field keeps the horizon and the noon sun in one frame; Earth view uses a calmer 52° lens.
    STATE.camera.fov = (mode === 'ground') ? 96 : (mode === 'earth' ? 52 : 55);
    STATE.camera.updateProjectionMatrix();

    // 离开地面视角时隐藏地面组，并恢复太阳/月球比例与位置（地面模式会将其移出并缩放）
    if (STATE.ground) STATE.ground.group.visible = (mode === 'ground');
    STATE.groundMode = (mode === 'ground');
    if (mode !== 'ground') {
        if (STATE.moon?.material?.emissive) STATE.moon.material.emissive.setRGB(0, 0, 0);
        if (STATE.sun) STATE.sun.scale.setScalar(1);
        updateEarthPosition();
        STATE.controls.enablePan = true;
        STATE.sunLight.position.set(0, 0, 0);
        STATE.sun.position.set(0, 0, 0); // 恢复太阳到场景原点（地面模式会将其移出）
    }

    if (mode === 'sun') {
        frameSunOverview();
        STATE.controls.target.set(0, 0, 0);
        STATE.controls.minDistance = 48;
        STATE.controls.maxDistance = Math.max(1250, framedDistance * 1.32);
        if (viewEl) viewEl.textContent = '公转全景';
    } else if (mode === 'earth') {
        const earthPos = STATE.earthGroup.position.clone();
        const offset = STATE.earth.material.uniforms.sunDirection.value.clone();
        offset.applyAxisAngle(STATE.camera.up, 0.96);
        offset.y += 0.30;
        // Keep the camera comfortably outside the lunar orbit while framing Earth clearly.
        const framing = 76 / Math.min(1, STATE.camera.aspect * 1.45);
        STATE.camera.position.copy(earthPos).add(offset.setLength(framing));
        STATE.controls.target.copy(earthPos);
        STATE.controls.minDistance = EARTH_RADIUS * 1.45;
        STATE.controls.maxDistance = 320;
        if (viewEl) viewEl.textContent = '地球近景';
    } else if (mode === 'ground') {
        if (STATE.sun) STATE.sun.scale.setScalar(0.35);
        STATE.controls.minDistance = 0.5;
        STATE.controls.maxDistance = 12;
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
    window.dispatchEvent(new Event('seasons:view'));
    if (share) updateShareUrl();
}

// ======== 分享链接 ========
function updateShareUrl() {
    const params = new URLSearchParams({
        t: String(Math.round(STATE.simTime)),
        v: STATE.currentViewMode,
        s: String(STATE.currentSpeedIndex),
    });
    if (!STATE.axialTiltOn) params.set('tilt', '0');
    if (STATE.paused) params.set('paused', '1');
    if (!STATE.showTerminator) params.set('terminator', '0');
    if (STATE.infoCity !== CITIES[0]) {
        params.set('city', STATE.infoCity.name);
        params.set('lat', STATE.infoCity.lat);
        params.set('lon', STATE.infoCity.lon);
    }
    try { history.replaceState(null, '', '?' + params); } catch (e) { /* file:// 等场景忽略 */ }
}

export function applyUrlParams() {
    const params = new URLSearchParams(location.search);
    const time = Number(params.get('t'));
    if (Number.isInteger(time) && time >= Date.UTC(2000, 0, 1, -8) && time < Date.UTC(2101, 0, 1, -8)) {
        STATE.simTime = time;
    }
    const speed = Number(params.get('s'));
    if (Number.isInteger(speed)) STATE.currentSpeedIndex = Math.max(0, Math.min(SPEED_LEVELS.length - 1, speed));
    STATE.axialTiltOn = params.get('tilt') !== '0';
    STATE.paused = params.get('paused') === '1';
    STATE.showTerminator = params.get('terminator') !== '0';
    const name = params.get('city')?.trim().slice(0, 10);
    const latitude = params.get('lat')?.trim();
    const longitude = params.get('lon')?.trim();
    if (name && latitude && longitude) {
        const lat = Number(latitude);
        const lon = Number(longitude);
        if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
            STATE.infoCity = CITIES.find(city => city.name === name && city.lat === lat && city.lon === lon)
                || { name, lat, lon, color: 0x66ff66, shared: true };
        }
    }
    return params.get('v');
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
// 播放继续时卡片仍展示选中的节气时刻，城市和地轴设置则跟随当前实验。
let selectedTerm = null;

function refreshTermCard() {
    if (!selectedTerm) return;
    const card = document.getElementById('term-card');
    if (!card) return;
    const { term, ts } = selectedTerm;
    const f = formatBeijing(ts);

    const orbitAngle = calculateOrbitAngle(ts);
    const sunLat = calculateSunLatitude(orbitAngle, ts);
    const city = STATE.infoCity;
    const dl = calculateDayLength(sunLat, city.lat, city.lon, ts);
    const dlText = dl.polar ? (dl.polar === 'day' ? '极昼' : '极夜') : dl.dayHours.toFixed(1) + '小时';

    const nameEl = document.getElementById('term-card-name');
    if (nameEl) {
        nameEl.textContent = term.name;
        nameEl.style.color = term.color;
    }

    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('term-card-date', f.date + ' ' + f.time.slice(0, 5));
    set('term-card-sunlat', formatLatitude(sunLat));
    set('term-card-daylen', dlText + '（' + city.name + '）');
    set('term-card-noon', noonSunAltitude(sunLat, city.lat).toFixed(1) + '°');
    card.classList.add('show');
}

function hideTermCard() {
    selectedTerm = null;
    const card = document.getElementById('term-card');
    if (card) card.classList.remove('show');
}

function jumpToSolarTerm(angleDeg) {
    const term = SOLAR_TERMS.find(t => t.angle === angleDeg);
    if (!term) return;
    const year = beijingYear(STATE.simTime);
    const targetDate = getTermDate(year, term.angle);
    STATE.simTime = targetDate.getTime();
    STATE.lastRealTime = Date.now();
    updateEarthPosition();
    updateTimeDisplay();
    updateInfoPanel();
    if (STATE.currentViewMode === 'ground') setViewMode('ground', false);
    if (STATE.currentViewMode === 'sun' || selectedTerm) {
        selectedTerm = { term, ts: STATE.simTime };
        refreshTermCard();
    }
    updateShareUrl();
}

function cityOptionLabel(city) {
    if (city.name === '新加坡') return '新加坡 · 赤道';
    if (city.name === '悉尼') return '悉尼 · 南半球';
    if (city.name === '特罗姆瑟') return '特罗姆瑟 · 北极圈';
    return city.name;
}

function refreshCitySelect() {
    const sel = document.getElementById('city-select');
    if (!sel) return;
    sel.innerHTML = '';
    const all = CITIES.slice();
    if (STATE.infoCity.shared && !all.includes(STATE.infoCity)) all.push(STATE.infoCity);
    all.forEach((city, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = cityOptionLabel(city);
        if (city === STATE.infoCity) opt.selected = true;
        sel.appendChild(opt);
    });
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
    selectCity(city, true);
    if (msg) { msg.textContent = '已添加：' + name + '（已切换至该城市）'; msg.style.color = '#90EE90'; }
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
    saveCustomCities();
    if (STATE.infoCity.custom) selectCity(CITIES[0], true);
    else refreshCitySelect();
    const msg = document.getElementById('city-add-msg');
    if (msg) { msg.textContent = '已清除全部自定义城市'; msg.style.color = 'rgba(255,255,255,0.6)'; }
}

function selectCity(city, focusEarth = false) {
    STATE.infoCity = city;
    refreshCitySelect();
    updateInfoPanel();
    refreshTermCard();
    if (STATE.currentViewMode === 'ground') {
        setViewMode('ground', false);
    } else if (focusEarth && STATE.currentViewMode === 'earth' && STATE.earth && STATE.earthGroup) {
        STATE.earth.updateMatrixWorld(true);
        const cityWorld = STATE.earth.localToWorld(latLonToVec3(city.lat, city.lon, EARTH_RADIUS));
        const earthPos = STATE.earthGroup.position;
        const dir = cityWorld.sub(earthPos).normalize();
        const dist = Math.max(26, STATE.camera.position.distanceTo(earthPos));
        STATE.camera.position.copy(earthPos).addScaledVector(dir, dist);
        STATE.controls.target.copy(earthPos);
    }
    updateShareUrl();
}

// ======== 初始化 UI ========
export function initUI() {
    document.addEventListener('visibilitychange', () => { STATE.lastRealTime = Date.now(); });
    const sunLink = document.getElementById('sun-closeup');
    sunLink.addEventListener('click', () => {
        const url = new URL(sunLink.href);
        url.search = new URLSearchParams({body:'Sun', t:Math.round(STATE.simTime), paused:+STATE.paused, s:STATE.currentSpeedIndex});
        sunLink.href = url;
    });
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
        if (STATE.paused) updateInfoPanel();
        updatePauseButton();
        STATE.lastRealTime = Date.now();
        updateShareUrl();
    }
    const pb = document.getElementById('pause-btn');
    const updatePauseButton = () => { pb.textContent = STATE.paused ? '▶ 继续' : '⏸ 暂停'; };
    pb.addEventListener('click', togglePause);
    updatePauseButton();

    // ---- 地轴倾角开关（四季成因对照实验）----
    const tiltBtn = document.getElementById('tilt-btn');
    const updateTiltButton = () => {
        tiltBtn.textContent = STATE.axialTiltOn ? '地轴倾斜' : '地轴直立';
        tiltBtn.setAttribute('aria-pressed', String(STATE.axialTiltOn));
        document.querySelectorAll('.arc-key .solstice-legend').forEach(el => {
            el.hidden = !STATE.axialTiltOn;
        });
    };
    tiltBtn.addEventListener('click', () => {
        STATE.axialTiltOn = !STATE.axialTiltOn;
        STATE.earthGroup.rotation.x = STATE.axialTiltOn ? AXIAL_TILT_RAD : 0;
        updateTiltButton();
        updateEarthPosition();
        updateInfoPanel();
        refreshTermCard();
        if (STATE.currentViewMode === 'ground') setViewMode('ground', false);
        updateShareUrl();
    });
    updateTiltButton();

    // ---- 晨昏线开关 ----
    const termBtn = document.getElementById('terminator-btn');
    const updateTerminatorButton = () => {
        termBtn.textContent = STATE.showTerminator ? '晨昏线开' : '晨昏线关';
        termBtn.setAttribute('aria-pressed', String(STATE.showTerminator));
    };
    termBtn.addEventListener('click', () => {
        STATE.showTerminator = !STATE.showTerminator;
        updateTerminatorButton();
        updateEarthPosition();
        updateShareUrl();
    });
    updateTerminatorButton();

    document.querySelectorAll('[data-view]').forEach(button => {
        button.addEventListener('click', () => setViewMode(button.dataset.view));
    });

    // ---- 截图按钮 ----
    const shotBtn = document.getElementById('screenshot-btn');
    if (shotBtn) shotBtn.addEventListener('click', takeScreenshot);

    const shareMessage = document.getElementById('share-message');
    let shareTimer = null;
    document.getElementById('share-btn').addEventListener('click', async () => {
        updateShareUrl();
        shareMessage.hidden = false;
        try {
            await navigator.clipboard.writeText(location.href);
            shareMessage.textContent = '已复制观测链接';
        } catch {
            shareMessage.textContent = '请复制地址栏中的观测链接。';
        }
        if (shareTimer) clearTimeout(shareTimer);
        shareTimer = setTimeout(() => { shareMessage.hidden = true; }, 3200);
    });

    // ---- 二分二至快捷跳转 ----
    document.querySelectorAll('[data-term-angle]').forEach(btn => {
        btn.addEventListener('click', () => {
            jumpToSolarTerm(Number(btn.dataset.termAngle));
        });
    });

    // ---- 移动端工具折叠 ----
    const toolsToggle = document.getElementById('tools-toggle');
    const toolbarEl = document.querySelector('.toolbar');
    if (toolsToggle && toolbarEl) {
        toolsToggle.addEventListener('click', () => {
            const expanded = toolbarEl.classList.toggle('expanded');
            toolsToggle.setAttribute('aria-expanded', String(expanded));
            toolsToggle.textContent = expanded ? '收起' : '工具';
        });
    }

    // ---- 调整时间与自定义城市（互斥展开） ----
    const adjustBtn = document.getElementById('adjust-btn');
    const timeAdjust = document.getElementById('time-adjust');
    const timeError = document.getElementById('time-error');
    const timeFields = Array.from(timeAdjust.querySelectorAll('input'));
    const cityBtn = document.getElementById('city-btn');
    const cityPanel = document.getElementById('city-add');
    function toggleCityPanel(open) {
        if (!cityPanel || !cityBtn) return;
        cityPanel.classList.toggle('show', open);
        cityBtn.setAttribute('aria-expanded', String(open));
        if (open) toggleTime(false);
    }
    function toggleTime(open) {
        timeAdjust.classList.toggle('show', open);
        adjustBtn.setAttribute('aria-expanded', String(open));
        if (open) {
            if (cityPanel && cityBtn) {
                cityPanel.classList.remove('show');
                cityBtn.setAttribute('aria-expanded', 'false');
            }
            const display = formatBeijing(STATE.simTime);
            const values = [...display.date.split('-'), ...display.time.split(':')];
            timeFields.forEach((field, index) => { field.value = Number(values[index]); });
            timeError.hidden = true;
            timeError.textContent = '';
        }
    }
    adjustBtn.addEventListener('click', () => toggleTime(!timeAdjust.classList.contains('show')));
    timeAdjust.addEventListener('submit', (event) => {
        event.preventDefault();
        const invalidField = timeFields.find(field => !Number.isInteger(field.valueAsNumber) || !field.validity.valid);
        const [year, month, day, hour, minute, second] = timeFields.map(field => field.valueAsNumber);
        const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
        if (invalidField || day > daysInMonth) {
            timeError.hidden = false;
            timeError.textContent = invalidField ? '请填写六项时间字段，并使用范围内的整数。' : '这个月没有所选日期。';
            (invalidField || timeFields[2]).focus();
            return;
        }
        STATE.simTime = Date.UTC(year, month - 1, day, hour - 8, minute, second);
        hideTermCard();
        STATE.lastRealTime = Date.now();
        updateEarthPosition();
        updateTimeDisplay();
        updateInfoPanel();
        if (STATE.currentViewMode === 'ground') setViewMode('ground', false);
        updateShareUrl();
        toggleTime(false);
        adjustBtn.focus();
    });

    // ---- 重置按钮 ----
    const resetBtn = document.getElementById('reset-btn');
    if (resetBtn) {
        resetBtn.addEventListener('click', function () {
            hideTermCard();
            STATE.simTime = Date.now();
            STATE.lastRealTime = Date.now();
            updateEarthPosition();
            updateTimeDisplay();
            updateInfoPanel();
            if (STATE.currentViewMode === 'ground') setViewMode('ground', false);
            updateShareUrl();
        });
    }

    // ---- 自定义城市面板 & 城市选择器 ----
    if (cityBtn && cityPanel) {
        cityBtn.addEventListener('click', function () {
            toggleCityPanel(!cityPanel.classList.contains('show'));
        });
    }
    const cityAddBtn = document.getElementById('city-add-btn');
    if (cityAddBtn) cityAddBtn.addEventListener('click', addCustomCity);
    const cityClearBtn = document.getElementById('city-clear-btn');
    if (cityClearBtn) cityClearBtn.addEventListener('click', clearCustomCities);
    const citySelect = document.getElementById('city-select');
    if (citySelect) {
        citySelect.addEventListener('change', () => {
            const all = CITIES.slice();
            if (STATE.infoCity.shared && !all.includes(STATE.infoCity)) all.push(STATE.infoCity);
            const picked = all[Number(citySelect.value)];
            if (picked) selectCity(picked, true);
        });
    }
    window.addEventListener('seasons:select-city', (e) => {
        if (e.detail) selectCity(e.detail, false);
    });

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
        if (e.code === 'Digit1') setViewMode('earth');
        if (e.code === 'Digit2') setViewMode('sun');
        if (e.code === 'Digit3') setViewMode('ground');
        if (e.code === 'KeyR') {
            hideTermCard();
            STATE.simTime = Date.now();
            STATE.lastRealTime = Date.now();
            updateEarthPosition();
            updateTimeDisplay();
            updateInfoPanel();
            if (STATE.currentViewMode === 'ground') setViewMode('ground', false);
            updateShareUrl();
        }
        if (e.code === 'Escape') {
            const hadPanel = timeAdjust.classList.contains('show')
                || (cityPanel && cityPanel.classList.contains('show'))
                || document.getElementById('term-card')?.classList.contains('show');
            toggleTime(false);
            toggleCityPanel(false);
            hideTermCard();
            if (!hadPanel && STATE.currentViewMode !== 'sun') setViewMode('sun');
        }
    });

    // ---- resize 防抖 ----
    let resizeTimer = null;
    window.addEventListener('resize', function () {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
            STATE.camera.aspect = window.innerWidth / window.innerHeight;
            if (STATE.currentViewMode === 'sun') {
                const nextDistance = overviewDistance();
                const factor = nextDistance / framedDistance;
                framedDistance = nextDistance;
                STATE.controls.maxDistance = Math.max(1250, framedDistance * 1.32);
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
                selectCity(city);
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
        if (termIntersects.length > 0) jumpToSolarTerm(termIntersects[0].object.userData.angle);
    });

    // 载入自定义城市
    loadCustomCities();
    if (STATE.infoCity.shared) {
        const shared = STATE.infoCity;
        const local = CITIES.find(city => city.name === shared.name && city.lat === shared.lat && city.lon === shared.lon);
        if (local) STATE.infoCity = local;
        else addCityMarker(shared);
    }
    refreshCitySelect();

    // 初始显示
    updateTimeDisplay();
    updateInfoPanel();
}

export { setViewMode };
