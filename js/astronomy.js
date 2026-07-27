// 天文计算：轨道角度、太阳直射纬度、月相、节气、昼长

import { STATE, SOLAR_TERMS, MOON_PHASE_NAMES, AXIAL_TILT_DEG } from './state.js';

// 春分参考点（约 3 月 20 日）
function getSpringEquinox(year) {
    return new Date(year, 2, 20, 0, 0, 0);
}

// 计算地球轨道角度（从春分点开始，弧度）
export function calculateOrbitAngle(timestamp) {
    const d = new Date(timestamp);
    let year = d.getFullYear();
    let spring = getSpringEquinox(year);
    if (d < spring) {
        year--;
        spring = getSpringEquinox(year);
    }
    const daysSinceEquinox = (d - spring) / 86400000;
    const angleDeg = (daysSinceEquinox / 365.25) * 360;
    return angleDeg * Math.PI / 180;
}

// 太阳直射纬度（度）
export function calculateSunLatitude(orbitAngleRad) {
    return AXIAL_TILT_DEG * Math.sin(orbitAngleRad);
}

// 月相（0 = 新月，0.5 = 满月）
export function calculateMoonPhase(timestamp) {
    const newMoonRef = Date.UTC(2000, 0, 6, 18, 14, 0);
    const daysSinceNew = (timestamp - newMoonRef) / 86400000;
    const synodicMonth = 29.530588;
    return (((daysSinceNew % synodicMonth) + synodicMonth) % synodicMonth) / synodicMonth;
}

// 当前节气名称
export function getCurrentSolarTerm(orbitAngleDeg) {
    const angle = ((orbitAngleDeg % 360) + 360) % 360;
    for (let i = SOLAR_TERMS.length - 1; i >= 0; i--) {
        if (angle >= SOLAR_TERMS[i].angle) return SOLAR_TERMS[i].name;
    }
    return SOLAR_TERMS[0].name;
}

// 季节名称
export function getSeasonName(orbitAngleDeg) {
    const angle = ((orbitAngleDeg % 360) + 360) % 360;
    if (angle < 90) return '春季';
    if (angle < 180) return '夏季';
    if (angle < 270) return '秋季';
    return '冬季';
}

// 昼长计算（含大气折射 + 太阳视半径修正）
// 返回 { dayHours, sunrise, sunset } 或 null（极昼/极夜）
export function calculateDayLength(sunLatitudeDeg, latDeg) {
    const lat = latDeg * Math.PI / 180;
    const decl = sunLatitudeDeg * Math.PI / 180;

    // -0.833° = 大气折射(~34') + 太阳视半径(~16')
    const cosHA = (Math.sin(-0.833 * Math.PI / 180) - Math.sin(lat) * Math.sin(decl))
                / (Math.cos(lat) * Math.cos(decl));

    if (cosHA < -1) return null; // 极昼
    if (cosHA > 1) return null;  // 极夜

    const ha = Math.acos(cosHA) * 180 / Math.PI;
    const dayHours = ha * 2 / 15;

    // 均时差修正（简化公式，精度约 1 分钟）
    const d = new Date(STATE.simTime);
    const dayOfYear = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 86400000);
    const B = 2 * Math.PI * (dayOfYear - 81) / 365;
    const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B); // 分钟

    // 经度修正：北京(116.4°E) 与北京时间标准经度(120°E) 的差
    const lonCorrection = (116.4 - 120) * 4; // -14.4 分钟

    const noonMin = 12 * 60 - eot - lonCorrection;
    const halfDay = dayHours / 2 * 60;
    const sr = noonMin - halfDay;
    const ss = noonMin + halfDay;

    const sunrise = String(Math.floor(sr / 60)).padStart(2, '0') + ':'
                  + String(Math.round(sr % 60)).padStart(2, '0');
    const sunset = String(Math.floor(ss / 60)).padStart(2, '0') + ':'
                 + String(Math.round(ss % 60)).padStart(2, '0');

    return { dayHours, sunrise, sunset };
}

// 根据节气角度计算对应日期
export function getTermDate(year, angleDeg) {
    const spring = new Date(year, 2, 20);
    const dayOffset = (angleDeg / 360) * 365.25;
    return new Date(spring.getTime() + dayOffset * 86400000);
}

// 月相名称
export function getMoonPhaseName(phase) {
    return MOON_PHASE_NAMES[Math.floor(phase * 8) % 8];
}

// ======== DOM 显示更新 ========

// 格式化时间
function formatDateTime(timestamp) {
    const d = new Date(timestamp);
    return {
        date: d.getFullYear() + '-'
            + String(d.getMonth() + 1).padStart(2, '0') + '-'
            + String(d.getDate()).padStart(2, '0'),
        time: String(d.getHours()).padStart(2, '0') + ':'
            + String(d.getMinutes()).padStart(2, '0') + ':'
            + String(d.getSeconds()).padStart(2, '0'),
    };
}

// 更新时间显示
export function updateTimeDisplay() {
    const f = formatDateTime(STATE.simTime);
    const timeEl = document.getElementById('sim-time');
    const dateEl = document.getElementById('sim-date');
    if (timeEl) timeEl.textContent = f.time;
    if (dateEl) dateEl.textContent = f.date;
}

// 更新信息面板
export function updateInfoPanel() {
    const orbitAngleRad = calculateOrbitAngle(STATE.simTime);
    const orbitAngleDeg = orbitAngleRad * 180 / Math.PI;
    const sunLat = calculateSunLatitude(orbitAngleRad);
    const moonPhase = calculateMoonPhase(STATE.simTime);

    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    set('orbit-angle', orbitAngleDeg.toFixed(1) + '°');
    set('sun-latitude', sunLat.toFixed(2) + '°');
    set('solar-term', getCurrentSolarTerm(orbitAngleDeg));
    set('moon-phase', getMoonPhaseName(moonPhase));
    set('season-name', getSeasonName(orbitAngleDeg));

    const dl = calculateDayLength(sunLat, 39.9);
    if (dl) {
        set('day-length', dl.dayHours.toFixed(1) + '小时');
        set('sunrise', dl.sunrise);
        set('sunset', dl.sunset);
    } else {
        set('day-length', '极昼/极夜');
        set('sunrise', '--');
        set('sunset', '--');
    }
}
