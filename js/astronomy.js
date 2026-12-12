// 公转全景、地面和太阳系观测台使用同一版本 Astronomy Engine。
import { SunPosition, EclipticGeoMoon } from '../lib/astronomy-2.1.19.js';
import { STATE, SOLAR_TERMS, MOON_PHASE_NAMES, STD_MERIDIAN_DEG } from './state.js';

// The frame, data panel and ground view often sample the same instant.
let solarTime, solarLongitude, lunarTime, moon;
export function solarLongitudeDeg(timestamp) {
    if (timestamp !== solarTime) {
        solarLongitude = SunPosition(new Date(timestamp)).elon;
        solarTime = timestamp;
    }
    return solarLongitude;
}

export function lunarPosition(timestamp) {
    if (timestamp !== lunarTime) {
        moon = EclipticGeoMoon(new Date(timestamp));
        lunarTime = timestamp;
    }
    return moon;
}

// 黄赤交角（度），长期变化对演示可忽略年变差
export function obliquityDeg(timestamp) {
    const jd = timestamp / 86400000 + 2440587.5;
    const n = jd - 2451545.0;
    return 23.439 - 0.0000004 * n;
}

// 计算地球轨道角度（弧度）= 太阳视黄经 λ，驱动 3D 场景中公转位置
export function calculateOrbitAngle(timestamp) {
    return solarLongitudeDeg(timestamp) * Math.PI / 180;
}

// 太阳直射纬度（赤纬 δ，度）。地轴对照实验中倾角关闭时直射点固定赤道。
export function calculateSunLatitude(orbitAngleRad, timestamp) {
    if (!STATE.axialTiltOn) return 0;
    const obl = obliquityDeg(timestamp || STATE.simTime) * Math.PI / 180;
    return Math.asin(Math.sin(obl) * Math.sin(orbitAngleRad)) * 180 / Math.PI;
}

// 月相（0 = 新月，0.5 = 满月）
export function calculateMoonPhase(timestamp) {
    return ((lunarPosition(timestamp).lon - solarLongitudeDeg(timestamp) + 360) % 360) / 360;
}

export function moonEclipticLatDeg(timestamp) {
    return lunarPosition(timestamp).lat;
}

// 日月食窗口提示：朔/望且月亮靠近黄白交点时可能发生
export function eclipseHint(timestamp) {
    const phase = calculateMoonPhase(timestamp);
    const lat = Math.abs(moonEclipticLatDeg(timestamp));
    if (lat > 1.5) return '—';
    if (phase < 0.03 || phase > 0.97) return '🌑 日食窗口（朔近交点）';
    if (Math.abs(phase - 0.5) < 0.03) return '🌕 月食窗口（望近交点）';
    return '—';
}

// 当前节气名称
export function getCurrentSolarTerm(orbitAngleDeg) {
    const angle = orbitAngleDeg < 0 ? (orbitAngleDeg % 360 + 360) % 360 : orbitAngleDeg % 360;
    for (let i = SOLAR_TERMS.length - 1; i >= 0; i--) {
        if (angle >= SOLAR_TERMS[i].angle) return SOLAR_TERMS[i].name;
    }
    return SOLAR_TERMS[0].name;
}

// 季节名称（按中国二十四节气四立划分：立春 315°、立夏 45°、立秋 135°、立冬 225°；南半球相反）
export function getSeasonName(orbitAngleDeg, latDeg = 39.9) {
    const angle = orbitAngleDeg < 0 ? (orbitAngleDeg % 360 + 360) % 360 : orbitAngleDeg % 360;
    const seasons = ['春季', '夏季', '秋季', '冬季'];
    let idx;
    if (angle >= 315 || angle < 45) idx = 0;
    else if (angle < 135) idx = 1;
    else if (angle < 225) idx = 2;
    else idx = 3;
    if (latDeg < 0) idx = (idx + 2) % 4;
    return seasons[idx];
}

// 格式化直射纬度为直观中文（北纬 / 南纬 / 赤道）
export function formatLatitude(latDeg) {
    if (Math.abs(latDeg) < 0.005) return '赤道 0.00°';
    return (latDeg > 0 ? '北纬 ' : '南纬 ') + Math.abs(latDeg).toFixed(2) + '°';
}

// 指定时刻的真太阳时角（弧度，正午为 0，上午负、下午正）
export function solarHourAngleRad(timestamp, lonDeg) {
    const utcMs = ((timestamp % 86400000) + 86400000) % 86400000;
    const beijingHour = (utcMs / 3600000 + 8) % 24;
    const eotHours = equationOfTime(timestamp) / 60;
    const lon = (lonDeg === undefined ? 116.397 : lonDeg);
    return ((beijingHour - 12 + eotHours) * 15 + (lon - STD_MERIDIAN_DEG)) * Math.PI / 180;
}

// 当前太阳高度角（度，负值表示在地平线以下）
export function currentSunAltitude(sunLatitudeDeg, latDeg, lonDeg, timestamp = STATE.simTime) {
    const lat = latDeg * Math.PI / 180;
    const decl = sunLatitudeDeg * Math.PI / 180;
    const H = solarHourAngleRad(timestamp, lonDeg);
    const sinAlt = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H);
    return Math.asin(Math.max(-1, Math.min(1, sinAlt))) * 180 / Math.PI;
}

// 均时差（分钟，简化公式，精度约 1 分钟）
export function equationOfTime(timestamp) {
    const d = new Date(timestamp);
    const dayOfYear = Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
        - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000);
    const B = 2 * Math.PI * (dayOfYear - 81) / 365;
    return 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
}

// 昼长/日出日落（当地时间 = UTC+8 北京时间）
// 返回 { dayHours, sunrise, sunset }；极昼/极夜返回 { polar: 'day' | 'night' }
export function calculateDayLength(sunLatitudeDeg, latDeg, lonDeg, timestamp = STATE.simTime) {
    const lat = latDeg * Math.PI / 180;
    const decl = sunLatitudeDeg * Math.PI / 180;

    // -0.833° = 大气折射(~34') + 太阳视半径(~16')
    const cosHA = (Math.sin(-0.833 * Math.PI / 180) - Math.sin(lat) * Math.sin(decl))
                / Math.max(1e-12, Math.cos(lat) * Math.cos(decl));

    if (cosHA < -1) return { polar: 'day' };   // 极昼
    if (cosHA > 1) return { polar: 'night' };  // 极夜

    const ha = Math.acos(cosHA) * 180 / Math.PI;
    const dayHours = ha * 2 / 15;

    const eot = equationOfTime(timestamp);
    const lon = (lonDeg === undefined ? 116.397 : lonDeg);
    const lonCorrection = (lon - STD_MERIDIAN_DEG) * 4; // 与东八区标准经线 120°E 的差（分钟）

    const noonMin = 12 * 60 - eot - lonCorrection;
    const halfDay = dayHours / 2 * 60;
    return { dayHours, sunrise: fmtClock(noonMin - halfDay), sunset: fmtClock(noonMin + halfDay) };
}

// 分钟数 → "HH:MM"（正确处理跨日与四舍五入进位，杜绝 "05:60"）
function fmtClock(minutesFloat) {
    const total = ((Math.round(minutesFloat) % 1440) + 1440) % 1440;
    return String(Math.floor(total / 60)).padStart(2, '0') + ':'
         + String(total % 60).padStart(2, '0');
}

// 正午太阳高度角 H = 90° − |φ − δ|
export function noonSunAltitude(sunLatitudeDeg, latDeg) {
    return 90 - Math.abs(latDeg - sunLatitudeDeg);
}

// 从北京时间公历元旦的黄经向前找，确保小寒至惊蛰也落在所选年份。
export function getTermDate(year, angleDeg) {
    const start = Date.UTC(year, 0, 1, -8);
    const arc = (angleDeg - solarLongitudeDeg(start) + 360) % 360;
    const guess = start + Math.round(arc / 360 * 365.25 * 86400000);
    // 黄经模型中周期修正的变化量小于 4°，在估计值前后 5 天二分可避开对跖点。
    let lo = guess - 5 * 86400000, hi = guess + 5 * 86400000;
    while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        const delta = solarLongitudeDeg(mid) - angleDeg;
        const diff = delta < -180 ? delta + 360 : delta > 180 ? delta - 360 : delta;
        if (diff >= 0) hi = mid;
        else lo = mid;
    }
    // 保留已跨入节气的第一个整数毫秒，避免 Date 截断后仍显示上一节气。
    return new Date(hi);
}

// 月相名称（按 ±1/16 周期居中划分，使"新月/满月"名称正对朔望时刻）
export function getMoonPhaseName(phase) {
    return MOON_PHASE_NAMES[Math.floor(((phase + 1 / 16) % 1) * 8)];
}

// ======== 北京时间显示（统一 UTC+8，与浏览器本地时区无关）========

function beijingParts(timestamp) {
    const d = new Date(timestamp + 8 * 3600000); // 移到东八区后读 UTC 字段
    return {
        y: d.getUTCFullYear(),
        mo: d.getUTCMonth() + 1,
        da: d.getUTCDate(),
        h: d.getUTCHours(),
        mi: d.getUTCMinutes(),
        s: d.getUTCSeconds(),
    };
}

export function beijingYear(timestamp) {
    return beijingParts(timestamp).y;
}

export function formatBeijing(timestamp) {
    const p = beijingParts(timestamp);
    const pad = (n) => String(n).padStart(2, '0');
    return {
        date: p.y + '-' + pad(p.mo) + '-' + pad(p.da),
        time: pad(p.h) + ':' + pad(p.mi) + ':' + pad(p.s),
    };
}

// 更新时间显示
export function updateTimeDisplay() {
    const f = formatBeijing(STATE.simTime);
    const timeEl = document.getElementById('sim-time');
    const dateEl = document.getElementById('sim-date');
    if (timeEl) timeEl.textContent = f.time;
    if (dateEl) dateEl.textContent = f.date + ' (北京时间)';
}

// 更新信息面板（数据针对 STATE.infoCity，默认北京；点击城市标记可切换）
export function updateInfoPanel() {
    const orbitAngleRad = calculateOrbitAngle(STATE.simTime);
    const orbitAngleDeg = solarLongitudeDeg(STATE.simTime);
    const sunLat = calculateSunLatitude(orbitAngleRad, STATE.simTime);
    const moonPhase = calculateMoonPhase(STATE.simTime);
    const city = STATE.infoCity;

    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    const setLabel = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };

    set('orbit-angle', orbitAngleDeg.toFixed(1) + '°');
    set('sun-latitude', formatLatitude(sunLat));

    setLabel('season-label', city.lat < 0 ? '南半球季节' : '北半球季节');
    if (STATE.axialTiltOn) {
        set('solar-term', getCurrentSolarTerm(orbitAngleDeg));
        set('season-name', getSeasonName(orbitAngleDeg, city.lat));
    } else {
        set('solar-term', '—');
        set('season-name', '四季消失（地轴未倾斜）');
    }

    set('moon-phase', getMoonPhaseName(moonPhase));
    set('eclipse-hint', eclipseHint(STATE.simTime));

    // 城市相关数据
    setLabel('city-name-label', city.name);
    setLabel('day-length-label', '昼长(' + city.name + ')');
    setLabel('sunrise-label', '日出(' + city.name + ')');
    setLabel('sunset-label', '日落(' + city.name + ')');
    setLabel('sun-alt-label', '当前高度(' + city.name + ')');
    setLabel('noon-alt-label', '正午高度(' + city.name + ')');

    const altNow = currentSunAltitude(sunLat, city.lat, city.lon, STATE.simTime);
    set('sun-alt', altNow >= 0 ? altNow.toFixed(1) + '°' : altNow.toFixed(1) + '° (夜)');
    set('noon-alt', noonSunAltitude(sunLat, city.lat).toFixed(1) + '°');

    const dl = calculateDayLength(sunLat, city.lat, city.lon, STATE.simTime);
    if (dl.polar) {
        set('day-length', dl.polar === 'day' ? '极昼' : '极夜');
        set('sunrise', '--');
        set('sunset', '--');
    } else {
        set('day-length', dl.dayHours.toFixed(1) + '小时');
        set('sunrise', dl.sunrise);
        set('sunset', dl.sunset);
    }
}
