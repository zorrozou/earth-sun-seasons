# 四季演示的渲染图层

| 文件 | 数据与处理 |
| --- | --- |
| cloud-cover.webp | NASA Goddard Space Flight Center, Reto Stöckli, MODIS。2002 年 Blue Marble 全球云量合成图，转为灰度 WebP。演示中的平流用于显示独立云层。[NASA 原始资料](https://science.nasa.gov/earth/earth-observatory/the-blue-marble-true-color-global-imagery-at-1km-resolution/) |
| earth-relief.png | Tozer, Sandwell, Smith, Olson, Beale & Wessel (2019), SRTM15+。由 GMT 的 10 弧分像素配准全球高程导出。红绿通道为东西、南北陆地坡度，蓝通道近似海陆边界，透明度通道保存由实际半径换算的陆地高度。着色时适当放大陆地坡度。[数据与引用](https://www.generic-mapping-tools.org/remote-datasets/earth-relief.html) · [原论文](https://doi.org/10.1029/2019EA000658) |
| lro-albedo.webp、lola-normals.webp、lola-height.webp | NASA's Scientific Visualization Studio, LRO/LROC WAC 与 LOLA。2K 反照率图，另由 LOLA 月面高程换算局部东、北向法线及网格高度位移。三张图的中央经线均为 0°。[NASA CGI Moon Kit](https://svs.gsfc.nasa.gov/4720/) |
| photosphere.webp | 本项目生成的球面颗粒纹理。多尺度球面细胞场和中低纬活动区模拟可见光光球的质感。 |

地表昼面与城市夜灯沿用本项目的 Earth_day 和 Earth_lights 图集。显示比例、云层运动及太阳活动纹理用于教学，观测时刻决定太阳方向、地球朝向和月相。

`preview/` 中的图像从对应原图缩小，供首次显示和节省流量模式使用。进入相关视角后，演示按需加载原分辨率图层。
