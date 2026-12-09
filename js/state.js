// 共享运行时状态 + 天文常量

export const ORBIT_RADIUS = 300;
export const SUN_RADIUS = 18;
export const MOON_ORBIT_RADIUS = 60;
export const EARTH_RADIUS = 15;
export const MOON_RADIUS = 3.6;
export const AXIAL_TILT_DEG = 23.5;
export const AXIAL_TILT_RAD = 23.5 * Math.PI / 180;

// 月球轨道（白道）相对黄道面的倾角，以及升交点方向（演示用固定值）
export const MOON_ORBIT_INCL_RAD = 5.0 * Math.PI / 180;
export const MOON_NODE_DEG = 0;

// 北京地理坐标与东八区标准经线（120°E）
export const BEIJING_LAT = 39.9042;
export const BEIJING_LON = 116.397;
export const BEIJING_LON_RAD = 116.397 * Math.PI / 180;
export const STD_MERIDIAN_DEG = 120;
export const STD_MERIDIAN_RAD = 120 * Math.PI / 180;

// 速率档位
export const SPEED_LEVELS = [1, 60, 600, 3600, 21600, 86400, 604800, 2592000, 7776000, 31536000];
export const SPEED_LABELS = [
    "1秒=1秒", "1秒=1分", "1秒=10分", "1秒=1时", "1秒=6时",
    "1秒=1天", "1秒=1周", "1秒=1月", "1秒=1季", "1秒=1年"
];

// 24 节气（角度 = 太阳黄经，从春分开始）
export const SOLAR_TERMS = [
    { name: "春分", angle: 0, color: "#00FF00" },
    { name: "清明", angle: 15, color: "#90EE90" },
    { name: "谷雨", angle: 30, color: "#98FB98" },
    { name: "立夏", angle: 45, color: "#FFFF00" },
    { name: "小满", angle: 60, color: "#FFD700" },
    { name: "芒种", angle: 75, color: "#FFA500" },
    { name: "夏至", angle: 90, color: "#FF4500" },
    { name: "小暑", angle: 105, color: "#FF6347" },
    { name: "大暑", angle: 120, color: "#FF0000" },
    { name: "立秋", angle: 135, color: "#FF8C00" },
    { name: "处暑", angle: 150, color: "#FFA07A" },
    { name: "白露", angle: 165, color: "#F0E68C" },
    { name: "秋分", angle: 180, color: "#FFA500" },
    { name: "寒露", angle: 195, color: "#DAA520" },
    { name: "霜降", angle: 210, color: "#CD853F" },
    { name: "立冬", angle: 225, color: "#87CEEB" },
    { name: "小雪", angle: 240, color: "#ADD8E6" },
    { name: "大雪", angle: 255, color: "#B0E0E6" },
    { name: "冬至", angle: 270, color: "#00BFFF" },
    { name: "小寒", angle: 285, color: "#1E90FF" },
    { name: "大寒", angle: 300, color: "#4169E1" },
    { name: "立春", angle: 315, color: "#32CD32" },
    { name: "雨水", angle: 330, color: "#00FA9A" },
    { name: "惊蛰", angle: 345, color: "#7CFC00" }
];

// 月相名称
export const MOON_PHASE_NAMES = [
    "新月", "峨眉月", "上弦月", "盈凸月", "满月", "亏凸月", "下弦月", "残月"
];

// 城市标记（前五座为常用中国城市，后三座为赤道/南半球/北极圈对照点；自定义城市追加于后）
export const CITIES = [
    { name: "北京", lat: 39.9042, lon: 116.397, color: 0xf0c47e },
    { name: "南宁", lat: 22.817, lon: 108.366, color: 0xaddad0 },
    { name: "深圳", lat: 22.543, lon: 114.058, color: 0xa9d5e7 },
    { name: "柳州", lat: 24.326, lon: 109.411, color: 0xe3b5ab },
    { name: "丹东", lat: 40.129, lon: 124.383, color: 0xc4d6ac },
    { name: "新加坡", lat: 1.352, lon: 103.820, color: 0x9fd8c4 },
    { name: "悉尼", lat: -33.868, lon: 151.209, color: 0xe8b99a },
    { name: "特罗姆瑟", lat: 69.649, lon: 18.955, color: 0xb9d6f2 }
];

// 可变运行时状态
export const STATE = {
    scene: null,
    camera: null,
    renderer: null,
    controls: null,
    texLoader: null,

    sun: null,
    sunLight: null,
    orbit: null,
    clouds: null,
    atmosphere: null,
    guides: null,
    subsolar: null,
    earth: null,
    earthGroup: null,
    moon: null,
    moonOrbitLine: null,
    terminatorLine: null,

    // 地面视角（太阳视运动）
    ground: null,
    groundMode: false,

    simTime: Date.now(),
    lastRealTime: Date.now(),
    paused: false,

    currentSpeedIndex: 0,
    currentViewMode: "sun",

    // 功能开关
    axialTiltOn: true,     // 地轴是否倾斜（四季成因对照实验）
    showTerminator: true,  // 是否显示晨昏线

    // 信息面板当前展示的城市（默认北京，点击城市标记可切换）
    infoCity: CITIES[0],

    solarTermSprites: [],
    cityElements: [],
    cityLabels: [],

    frameCount: 0,
};
