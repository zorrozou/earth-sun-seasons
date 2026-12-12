# 地球与四季

在[地球近景](https://zorrozou.online/earth-sun-seasons/?v=earth)看晨昏线和直射点，在[公转全景](https://zorrozou.online/earth-sun-seasons/?v=sun)跳转节气，在地面视角比较城市的太阳高度。公转全景的“近观太阳”会将同一模拟时刻传给太阳系观测台。

## 读图

- 太阳视黄经、月球地心黄经和黄纬由随站提供的 [Astronomy Engine 2.1.19](https://github.com/cosinekitty/astronomy) 计算。节气时刻采用北京时间。四季按四立划分，太阳系观测台中的天文季节按二分二至划分。
- 地球、月球和太阳的尺寸与间距为教学比例。月球轨道圆环以当下及六小时后的方向估算轨道平面，使用固定示意半径。日冕、地表天气、云影和夜灯用于展示光照关系。地球纹理和月面数据见[素材说明](textures/SOURCES.md)。
- 日出日落是模型估算。日月食窗口根据朔望和月球黄纬给出粗略提示。实际食相、持续时间和可见地区请参照[天文食表](https://eclipse.gsfc.nasa.gov/)。

从项目根目录运行 `node tests/seasons.mjs` 可校验节气边界、直射纬度与日月食窗口。
