import type { TutorialChapter } from './tutorialContent.js';
import type { ShaderParameter } from '../parameters.js';

export const advancedStages = [
  { title: '参数与动画', description: '从参数槽位出发，用关键帧控制运动节奏。' },
  { title: '传感器与声音', description: '让设备运动与声音驱动画面。' },
  { title: '3D 材质', description: '从 UV 到多通道材质，检查模型与环境光。' },
  { title: '工程实践', description: '拆分渲染流程，测量开销并交付实时素材。' },
];
type Lesson = TutorialChapter & {
  source: string;
  buffer?: string;
  baseId?: string;
  keys?: NonNullable<ShaderParameter['keys']>;
  views: [string, string];
  start: number;
  target: number;
  step: number;
};

export const advancedLessons: Lesson[] = [
  {
    id: 'param-slots',
    stage: 8,
    title: '用 iParams 控制半径',
    goal: '把一个数值控件接到圆的边界上。',
    intro: '参数面板把八个槽位传给着色器。第一个槽位编号为 0，标量从 x 分量读取。',
    detail: '在新草稿的参数面板拖动 Radius。实验中的倍率决定同一个滑块值在画面中占多大范围。',
    formula: 'r = iParams[0].x × amount',
    pitfall: '面板拖动排序后仍按槽位编号读取。先确认编号，再检查分量。',
    exercise: '再加一个控制描边厚度的滑块，让半径和描边独立变化。',
    change: '用参数取代写死的半径。',
    expected: '中心有一枚青色圆盘，圆周亮度向外平滑降低。',
    steps: [
      { title: '读槽位', body: '按高度归一化屏幕，用灰度显示每个像素到中心的距离。距离相同的像素在同一圆周上。' },
      { title: '比较距离', body: '读取 Radius 并乘以实验倍率，减去半径后检查负值区域，预览中白色代表圆内。' },
      { title: '着色', body: '把覆盖率当作混合权重，再用到圆心的距离压暗边缘，使调整半径的效果容易辨认。' },
    ],
    references: [],
    experiment: { parameter: '半径倍率', before: '1', after: '1.6', expected: '圆盘向外扩张，圆心保持不变。' },
    start: 1,
    target: 1.6,
    step: 0.01,
    views: ['vec3f(d)', 'vec3f(mask)'],
    baseId: 'circle',
    source: `// @slider Radius 0.1 0.6 0.45
fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 1.0;
  let r = iParams[0].x*amount;
  let d = length(p);
  let mask = 1.0-smoothstep(r-0.012,r+0.012,d);
  return vec4f(mix(vec3f(0.02,0.04,0.08),vec3f(0.1,0.96,0.8)*(1.0-d*0.6),mask),1.0);
}`,
  },
  {
    id: 'param-color',
    stage: 8,
    title: '颜色参数与插值',
    goal: '用两个取色器给同一条渐变换色。',
    intro: '颜色槽使用 rgb 三个分量。把位置作为权重，端点颜色和过渡位置就能分开控制。',
    detail: '在参数面板更换 Dawn 与 Sky。横坐标先经过幂函数，指数越大，左端颜色保留得越久。',
    formula: 'C = mix(Dawn, Sky, pow(u, k))',
    pitfall: '只读 .x 会丢失绿色和蓝色。颜色参数也不决定输出透明度。',
    exercise: '将横向过渡换成以鼠标为中心的径向渐变。',
    change: '让两个 RGB 槽共享一条权重曲线。',
    expected: '画面从橙色连续过渡到蓝紫色。',
    steps: [
      { title: '放置色标', body: '在左右半屏分别填入两个槽位的 RGB 值，先确认取色器、槽位和通道顺序匹配。' },
      { title: '观察权重', body: '用横坐标的幂次构造零到一的权重，单独显示灰度时可以直观看到过渡集中在哪一段。' },
      { title: '混合端点', body: '将灰度权重送入 mix，在每个像素独立插值三个颜色分量，再写入不透明的输出。' },
    ],
    references: [],
    experiment: { parameter: '渐变指数', before: '1', after: '3', expected: '暖色向右延伸，两端颜色保持不变。' },
    start: 1,
    target: 3,
    step: 0.01,
    views: ['select(a,b,uv.x>0.5)', 'vec3f(w)'],
    source: `// @color Dawn #ff9340
// @color Sky #3452df
fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 1.0;
  let a = iParams[0].rgb;
  let b = iParams[1].rgb;
  let w = pow(uv.x,amount);
  return vec4f(mix(a,b,w),1.0);
}`,
  },
  {
    id: 'param-vector',
    stage: 8,
    title: '向量控件与二维位置',
    goal: '用一个 vec2 同时移动两个坐标。',
    intro: '向量控件用连续槽位保存分量，首槽会打包完整向量。Center 可以从 iParams[0].xy 一次读出。',
    detail: '新草稿里拖动 Center，观察十字中心跟随控件。距离乘上宽高比，保持光斑呈圆形。',
    formula: 'q = (uv − Center) × vec2(width / height, 1)',
    pitfall: 'vec2 会占两个槽。下一个独立标量从第 2 号槽开始。',
    exercise: '添加 vec2 控制半轴，做一枚可移动的椭圆光斑。',
    change: '用二维坐标统一控制光斑和准线。',
    expected: '十字准线交点有一团柔和的青色光。',
    steps: [
      {
        title: '读出两个分量',
        body: '红色和绿色分别显示距控件中心的水平距离和竖直距离。两个通道同时变暗的点就是中心。',
      },
      { title: '修正比例', body: '把横向距离乘以画布宽高比，再求距离平方。用指数衰减显示光斑，比较不同画幅下的形状。' },
      { title: '叠加准线', body: '选择横纵距离绝对值中的较小值，得到最近轴线的距离，再用窄过渡绘制十字准线。' },
    ],
    references: [],
    experiment: { parameter: '光斑衰减', before: '12', after: '55', expected: '光斑收紧，十字交点不移动。' },
    start: 12,
    target: 55,
    step: 1,
    views: ['vec3f(abs(q),0.0)', 'vec3f(spot)'],
    source: `// @vec2 Center 0.42 0.55
fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 12.0;
  let q = (uv-iParams[0].xy)*vec2f(iResolution.x/iResolution.y,1.0);
  let spot = exp(-amount*dot(q,q));
  let axis = 1.0-smoothstep(0.002,0.006,min(abs(q.x),abs(q.y)));
  return vec4f(vec3f(0.08,0.8,0.95)*spot+vec3f(0.5*axis),1.0);
}`,
  },
  {
    id: 'param-annotations',
    stage: 8,
    title: '用注释生成参数',
    goal: '让源码携带控件名称、范围和初始值。',
    intro: '运行启用的 Pass 时，编辑器会识别 @slider、@color 和 @toggle。注释负责生成控件，表达式负责读取槽位。',
    detail: '转入新草稿，在第一行写入新的参数名后运行，观察新增槽位。修改已有同名注释的默认值不会覆盖面板里调好的值。',
    formula: '// @slider Bands 2 16 6 1',
    pitfall: '删除参数前先删除对应注释，否则再次运行会补回控件。',
    exercise: '增加一个颜色注释，并让开关在两套条纹配色之间切换。',
    change: '三种声明共同控制条纹。',
    expected: '平行条纹由窄到宽重复，Invert 可以交换明暗。',
    steps: [
      {
        title: '生成数值控件',
        body: '滑块依次填写名称、最小值、最大值、默认值和步长。把当前条纹数乘以横坐标再取小数部分。',
      },
      { title: '接入开关', body: '用阈值从每个周期截出亮带。将第三个槽的数值同零点五比较，得到反相开关的布尔状态。' },
      {
        title: '应用颜色',
        body: '从第二个槽读取颜色，开关打开时使用一减遮罩。更换取色器后观察条纹的间距是否仍然一致。',
      },
    ],
    references: [],
    experiment: { parameter: '亮带阈值', before: '0.25', after: '0.75', expected: '阈值提高，亮条纹变窄。' },
    start: 0.25,
    target: 0.75,
    step: 0.01,
    views: ['vec3f(u)', 'vec3f(k)'],
    source: `// @slider Bands 2 16 6 1
// @color Ink #32dabb
// @toggle Invert false
fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 0.25;
  let u = fract(uv.x*iParams[0].x);
  let mask = smoothstep(amount-0.02,amount+0.02,u);
  let k = select(mask,1.0-mask,iParams[2].x>0.5);
  return vec4f(iParams[1].rgb*k,1.0);
}`,
  },
  {
    id: 'param-keyframes',
    stage: 8,
    title: '关键帧与时间轴',
    goal: '用三个时间点定义往返运动。',
    intro: '参数 Position 在 0、1、2 秒分别取 0.15、0.85、0.15。着色器读到的是当前时间求值后的值。',
    detail: '打开新草稿的时间轴，移动中间关键帧再定位到同一时刻。时间点影响运动速度，横向范围由端点值决定。',
    formula: 'x(t) = mix(x₀, x₁, (t − t₀)/(t₁ − t₀))',
    pitfall: '最后一个关键帧之后保持末值。想反复观察，请在时间轴开启 0 到 2 秒区间循环。',
    exercise: '在 1.5 秒新增一个关键帧，使返回途中短暂停顿。',
    change: '将位置交给工程中的真实关键帧。',
    expected: '小球沿水平轨道往返一次，随后停在左边。',
    steps: [
      { title: '设置起点', body: '用亮暗分界标记槽位的横坐标，定位到零秒检查分界是否在画布宽度百分之十五的位置。' },
      {
        title: '在端点间插值',
        body: '以一半宽度为中心缩放位移，再从像素位置减去当前横坐标，得到跟随关键帧移动的小球。',
      },
      {
        title: '核对时间点',
        body: '加上水平轨道作为固定参照。分别定位到零秒、一秒和两秒，对照三个位置与面板中的键值。',
      },
    ],
    references: [],
    experiment: { parameter: '运动范围', before: '1', after: '0.5', expected: '轨道上的移动距离减半。' },
    start: 1,
    target: 0.5,
    step: 0.01,
    views: ['vec3f(step(x,uv.x))', 'vec3f(ball)'],
    keys: [
      { time: 0, value: 0.15 },
      { time: 1, value: 0.85 },
      { time: 2, value: 0.15 },
    ],
    source: `// @slider Position 0 1 0.15
fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 1.0;
  let x = 0.5+(iParams[0].x-0.5)*amount;
  let q = vec2f((uv.x-x)*iResolution.x/iResolution.y,uv.y-0.5);
  let ball = 1.0-smoothstep(0.055,0.062,length(q));
  return vec4f(vec3f(0.02,0.12,0.2)+vec3f(0.2,0.84,0.65)*ball+vec3f(0.22*exp(-abs(p.y)*48.0)),1.0);
}`,
  },
  {
    id: 'param-easing',
    stage: 8,
    title: '缓动与速度曲线',
    goal: '对比匀速和平滑过渡的位移。',
    intro: '把每个时间段归一化到 0 至 1。平滑插值会在两端减速，中点处穿过与线性插值相同的值。',
    detail:
      '下轨使用时间计算匀速位置，上轨使用带 smooth 缓动的参数。打开时间轴，把起始键的缓动改为保持，观察位置突变。',
    formula: 's(t) = t²(3 − 2t)',
    pitfall: '缓动属于起始关键帧，控制它到下一个键之间的路程。比较时要使用相同的时间区间。',
    exercise: '试用缓入和缓出，记录在半程时间哪个小球走得更远。',
    change: '用两条轨道观察缓动带来的时差。',
    expected: '两个色点起终位置一致，中间会相互超越。',
    steps: [
      {
        title: '画匀速参照',
        body: '将两秒归一化到零和一之间并限制范围，得到直线型权重。灰度曲线的高度表示对应时刻的位移。',
      },
      { title: '画平滑曲线', body: '在同一坐标系显示三次平滑曲线。靠近两端时曲线平缓，中点附近斜率比直线更大。' },
      {
        title: '对照真实关键帧',
        body: '把上下两行分别绑定到线性时间和参数插值结果。重新从零播放，观察两点的水平间距变化。',
      },
    ],
    references: [],
    experiment: { parameter: '缓动混合比例', before: '1', after: '0', expected: '上方的点改为匀速，两点水平对齐。' },
    start: 1,
    target: 0,
    step: 0.01,
    views: [
      'vec3f(1.0-smoothstep(0.005,0.02,abs(uv.y-uv.x)))',
      'vec3f(1.0-smoothstep(0.005,0.02,abs(uv.y-smoothstep(0.0,1.0,uv.x))))',
    ],
    keys: [
      { time: 0, value: 0, ease: 'smooth' },
      { time: 2, value: 1 },
    ],
    source: `// @slider Progress 0 1 0
fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 1.0;
  let t = clamp(iTime/2.0,0.0,1.0);
  let k = mix(t,iParams[0].x,amount);
  let x = mix(-0.78,0.78,select(t,k,p.y>0.0));
  let dist = length(vec2f(p.x-x,abs(p.y)-0.3));
  return vec4f(select(vec3f(0.95,0.6,0.1),vec3f(0.2,0.92,0.85),p.y>0.0)*(0.08+exp(-80.0*dist*dist)),1.0);
}`,
  },
  {
    id: 'sensor-gyro',
    stage: 9,
    title: '陀螺仪与角速度',
    goal: '把绕轴旋转的速度映射到指针偏转。',
    intro: 'iGyro 的三个分量是绕设备轴的角速度，单位为弧度每秒。静止、未授权或浏览器没有读数时，三个分量都归零。',
    detail:
      '在 Web 新草稿的参数面板启用陀螺仪，或使用模拟输入改变 z。图中短刻度表示倍率对应的量程，指针只读取实际输入。',
    formula: 'θ = clamp(iGyro.z × amount, −1.4, 1.4)',
    pitfall: '角速度没有累计方向。转动后停住，指针就会回到中央。',
    exercise: '在模拟面板依次输入正负角速度，检查偏转方向和饱和范围。',
    change: '把带符号的传感器输入变成可读角度。',
    expected: '刻度围绕圆心，静止时指针竖直向上。',
    steps: [
      { title: '建立角度标尺', body: '以竖直向上为零点，用横坐标和纵坐标计算像素方向。先用灰度确认左右两端的符号。' },
      { title: '限定偏转范围', body: '将绕屏幕法向的角速度乘以增益后限幅，按像素角度和目标角度的差值画出一根指针。' },
      {
        title: '添加量程标记',
        body: '用正负一弧度每秒作为标定输入绘制两条短刻度。没有传感器也能调整倍率并观察刻度变化。',
      },
    ],
    references: [],
    experiment: {
      parameter: '角速度增益',
      before: '0.4',
      after: '1.2',
      expected: '两条量程标线分开，相同角速度下指针偏转更大。',
    },
    start: 0.4,
    target: 1.2,
    step: 0.01,
    views: ['vec3f(0.5+a/6.283185)', 'vec3f(needle)'],
    baseId: 'mouse-position',
    source: `fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 0.4;
  let a = atan2(p.x,p.y);
  let r = length(p);
  let theta = clamp(iGyro.z*amount,-1.4,1.4);
  let needle = exp(-abs(a-theta)*45.0)*(1.0-smoothstep(0.6,0.62,r));
  let ticks = exp(-abs(abs(a)-amount)*30.0)*exp(-abs(r-0.7)*24.0);
  return vec4f(vec3f(0.1,0.9,0.78)*needle+vec3f(1.0,0.62,0.1)*ticks+vec3f(0.3*exp(-abs(r-0.76)*70.0)),1.0);
}`,
  },
  {
    id: 'sensor-acceleration',
    stage: 9,
    title: '加速度与位移映射',
    goal: '让光点响应设备的线性加速度。',
    intro: 'iAccelerometer.xy 表示以米每二次方秒为单位的瞬时加速度。这里用它直接控制光点偏移，没有积分为物理位置。',
    detail: '在支持运动传感器的设备上打开新草稿并授权。中心圆环表示参考加速度对应的偏移，电脑上也能用它校准比例。',
    formula: 'offset = clamp(a.xy / 10, −1, 1) × amount',
    pitfall: '加速度突变很快，持续倾斜不一定产生线性加速度。要读倾斜角请使用姿态向量。',
    exercise: '用 Buffer A 平滑连续两帧的偏移，比较响应延迟。',
    change: '给输入设置参考尺度并限制最大位移。',
    expected: '中心有一束亮光，校准环随灵敏度扩大。',
    steps: [
      { title: '选择参考尺度', body: '先把屏幕位置按参考尺度着色。以每秒平方十米为输入上限，便于在不同设备之间比较。' },
      {
        title: '限制输入幅度',
        body: '将两个分量分别除以参考值，再限制到负一和一之间。灰度光点显示实际输入映射后的中心。',
      },
      {
        title: '画出校准圆环',
        body: '把每个像素到原点的距离与偏移上限比较。单轴达到参考加速度时，光点应移到圆环附近。',
      },
    ],
    references: [],
    experiment: {
      parameter: '偏移上限',
      before: '0.25',
      after: '0.8',
      expected: '校准环扩大，光点对相同加速度更加敏感。',
    },
    start: 0.25,
    target: 0.8,
    step: 0.01,
    views: ['vec3f(abs(p)/amount,0.0)', 'vec3f(light)'],
    source: `fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 0.25;
  let shift = clamp(iAccelerometer.xy/10.0,vec2f(-1.0),vec2f(1.0))*amount;
  let light = exp(-18.0*length(p-shift));
  let ring = exp(-65.0*abs(length(p)-amount));
  return vec4f(vec3f(0.3,0.8,1.0)*ring+vec3f(1.0,0.65,0.3)*light*2.0+vec3f(0.025,0.04,0.08),1.0);
}`,
  },
  {
    id: 'sensor-orientation',
    stage: 9,
    title: '设备姿态与地平线',
    goal: '用倾斜角旋转一条地平线。',
    intro: 'ShaderLab 按 β、γ、α 的顺序把角度放入 iOrientation，单位为弧度。这里选用第二个分量控制横滚。',
    detail: '实验提供一个可调的安装偏角。没有传感器时看到的倾斜完全来自偏角，授权后再叠加真实读数。',
    formula: 'h = dot(p, vec2(sin(γ+b), cos(γ+b)))',
    pitfall: '角度已经是弧度，再乘 π/180 会让转动看起来几乎没有响应。',
    exercise: '让 β 控制地平线高度，移动手机并检查是否还需要校准零点。',
    change: '用旋转后的法向量切分天空和地面。',
    expected: '天空和深色地面之间有一道明亮的斜线。',
    steps: [
      { title: '确定方向', body: '选择姿态向量第二个分量作为横滚角，加上安装偏角。用方向场观察像素在法线上的投影。' },
      { title: '划分两侧', body: '投影为正的一侧是天空，负的一侧是地面。将零附近的窄区域做平滑过渡，避免边缘锯齿。' },
      { title: '强调水平线', body: '将投影绝对值转换成发光强度，让分界线在两种背景上都清楚。调节偏角并观察旋转中心。' },
    ],
    references: [],
    experiment: {
      parameter: '安装偏角（弧度）',
      before: '0.15',
      after: '0.75',
      expected: '地平线顺时针倾斜，经过画面中心。',
    },
    start: 0.15,
    target: 0.75,
    step: 0.01,
    views: ['vec3f(0.5+0.35*h)', 'vec3f(sky)'],
    source: `fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 0.15;
  let a = iOrientation.y+amount;
  let h = dot(p,vec2f(sin(a),cos(a)));
  let sky = smoothstep(-0.01,0.01,h);
  return vec4f(mix(vec3f(0.13,0.06,0.12),vec3f(0.09,0.55,0.85),sky)+vec3f(exp(-abs(h)*14.0)),1.0);
}`,
  },
  {
    id: 'sensor-fft',
    stage: 9,
    title: 'FFT 与频谱柱',
    goal: '从频谱纹理读取不同频段的强度。',
    intro: 'audioFFT(x) 接受归一化频谱位置。把画布分成等宽列，每列只读一个中心位置，避免柱顶连续起伏。',
    detail: '在 Web 新草稿选择音频输入。下方橙色短柱是固定的测试谱，青色部分才来自实时频谱。示例不会主动启用麦克风。',
    formula: 'bin = (floor(uv.x × N) + 0.5) / N',
    pitfall: '频谱位置不等于赫兹。缺少音频输入时，实时频谱为零，测试谱仍保留。',
    exercise: '去掉测试谱，再把采样位置平方，给低频分配更多屏幕宽度。',
    change: '用分段采样显示连续频谱。',
    expected: '橙色测试柱呈波浪形，接入音频后出现青色柱。',
    steps: [
      { title: '把横轴分格', body: '用横坐标乘柱数，整数部分选择频段，小数部分控制柱间距。先查看循环的灰度斜坡。' },
      { title: '从中心取样', body: '每列加半格后除以总列数，把取样位置限制在零和一之间。先用固定测试谱确认高度计算。' },
      { title: '叠加输入', body: '在测试谱上方加上实际频谱幅度，用两种颜色分隔。关闭音频输入时，只有底部橙色柱保留。' },
    ],
    references: [],
    experiment: { parameter: '频谱柱数', before: '24', after: '56', expected: '柱子更密，每一列覆盖更窄的频段。' },
    start: 24,
    target: 56,
    step: 1,
    views: ['vec3f(fract(cell))', 'vec3f(gap*step(uv.y,referenceLevel))'],
    source: `fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 24.0;
  let cell = uv.x*amount;
  let x = (floor(cell)+0.5)/amount;
  let referenceLevel = 0.14+0.1*sin(20.0*x);
  let h = referenceLevel+0.72*audioFFT(x);
  let gap = smoothstep(0.05,0.1,fract(cell))*(1.0-smoothstep(0.9,0.95,fract(cell)));
  return vec4f(select(vec3f(1.0,0.48,0.16),vec3f(0.1,0.9,0.95),uv.y>referenceLevel)*gap*(1.0-smoothstep(h-0.012,h,uv.y)),1.0);
}`,
  },
  {
    id: 'sensor-bands',
    stage: 9,
    title: '频段驱动的光环',
    goal: '用三个频段分别控制形状、亮度和波纹。',
    intro: 'iAudioBands.xyz 分别汇总低、中、高频。把不同频段分配给不同视觉属性，比让所有属性同步闪烁更容易辨认。',
    detail: '在 Web 新草稿播放自己的音频或授权麦克风。没有输入时只保留基础圆环。实时声音不会随 HYA 导出。',
    formula: 'r = r₀ + k × low + 0.08 × high × sin(24θ)',
    pitfall: '基础半径要留出余量，否则低频峰值会把轮廓推出屏幕。',
    exercise: '用 audioWave(uv.x) 单独画一条波形，与频段光环对照。',
    change: '分离基础形状和实时音频调制。',
    expected: '蓝绿色圆环随低频扩张，高频为边缘增加细纹。',
    steps: [
      { title: '读取低频', body: '把低频强度乘以较小的位移量，再加到基础半径上。先观察无输入时圆盘是否保持稳定。' },
      { title: '叠加高频', body: '用极角产生一圈周期花纹，再由高频决定起伏幅度。先只显示距离为零附近的细线。' },
      { title: '控制发光', body: '用中频控制外围光晕的亮度，同时保留最低亮度。输入中断时依然能辨识圆环的形状。' },
    ],
    references: [],
    experiment: { parameter: '基础半径', before: '0.32', after: '0.6', expected: '静音时圆环也会扩大。' },
    start: 0.32,
    target: 0.6,
    step: 0.01,
    views: ['vec3f(step(length(p),r))', 'vec3f(ring)'],
    source: `fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 0.32;
  let bands = iAudioBands;
  let r = amount+0.22*bands.x;
  let d = abs(length(p)-r-0.08*bands.z*sin(24.0*atan2(p.y,p.x)));
  let ring = exp(-d*54.0);
  return vec4f(vec3f(0.18,0.85,1.0)*(ring+(0.3+bands.y)*exp(-d*8.0)),1.0);
}`,
  },
  {
    id: 'material-uv',
    stage: 10,
    title: 'UV 接缝与贴图方向',
    goal: '用坐标色和方格检查模型贴图。',
    intro: '画布上的 uv 对应输出纹理的位置。几何体用自己的 UV 查找这张纹理，模型展开方式决定哪些位置会被拉伸。',
    detail: '转入新草稿，依次选择球体和立方体，使用基础材质。红色朝 U 增大的方向变化，绿色朝 V 增大的方向变化。',
    formula: 'cell = fract(uv × tiles)',
    pitfall: '画布宽高比修正适合绘制等比例图形，检查纹理坐标时应保留完整的零到一范围。',
    exercise: '让 U 翻转，比较球体上的接缝方向和立方体各面的方格。',
    change: '把坐标编码成颜色并叠加方向网格。',
    expected: '左下角较暗，红色向右、绿色向上增强，网格显示分区。',
    steps: [
      {
        title: '显示坐标',
        body: '直接输出两个坐标分量，把第三个分量设为固定值。在模型上寻找颜色跳变的位置来定位接缝。',
      },
      { title: '重复网格', body: '对两个方向分别乘以格数再取小数，得到每个格子的局部坐标。预览里格子间距应保持均匀。' },
      { title: '检查变形', body: '把局部坐标靠近零的部分标为白线，叠加到坐标色上。映射到球面后比较赤道和极区的密度。' },
    ],
    references: [],
    experiment: { parameter: '每轴格数', before: '6', after: '14', expected: '方格变密，颜色方向保持不变。' },
    start: 6,
    target: 14,
    step: 1,
    views: ['tint', 'vec3f(cell,0.0)'],
    baseId: 'textures',
    source: `fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 6.0;
  let cell = fract(uv*amount);
  let grid = 1.0-smoothstep(0.02,0.07,min(cell.x,cell.y));
  let tint = vec3f(uv,0.28);
  return vec4f(mix(tint,vec3f(1.0),grid),1.0);
}`,
  },
  {
    id: 'material-normal',
    stage: 10,
    title: '切线空间法线贴图',
    goal: '把有正负的法线编码成 RGB 纹理。',
    intro: '切线空间里，平坦表面的法线朝向正 Z。用正弦函数的斜率构造横向起伏，再归一化让向量只表示方向。',
    detail: '教程显示数据贴图。打开新草稿，在画面与材质中选择球体和 PBR Normal，移动主光检查凹凸是否符合预期。',
    formula: 'rgb = normalize(vec3(−∂h/∂u, 0, 1)) × 0.5 + 0.5',
    pitfall: '法线必须按线性数据读取。平面应接近 (0.5, 0.5, 1)，额外的颜色校正会改变方向。',
    exercise: '增加 V 方向的坡度，做一张交叉波纹法线图。',
    change: '将高度变化转换成可供材质采样的方向。',
    expected: '蓝紫色条带中红色分量交替变化。',
    steps: [
      { title: '定义起伏', body: '沿横向重复六次正弦波，先看标量高度的灰度图。波峰最高，但该点的局部斜率接近零。' },
      { title: '从斜率求方向', body: '余弦描述高度变化趋势。把斜率取负作为切向分量，保留正向深度，再把向量归一化。' },
      { title: '打包法线', body: '将每个方向分量从负一到一映射为零到一。蓝色表示向外的分量，红色表示切向偏转。' },
    ],
    references: [],
    experiment: {
      parameter: '坡度幅度',
      before: '0.3',
      after: '1.4',
      expected: '法线倾斜增加，条带的红蓝差异更明显。',
    },
    start: 0.3,
    target: 1.4,
    step: 0.01,
    views: ['vec3f(0.5+0.5*sin(phase))', 'vec3f(0.5+0.5*n.x)'],
    source: `fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 0.3;
  let phase = uv.x*37.6991;
  let n = normalize(vec3f(-amount*cos(phase),0.0,1.0));
  return vec4f(n*0.5+0.5,1.0);
}`,
  },
  {
    id: 'material-roughness',
    stage: 10,
    title: '粗糙度与高光',
    goal: '将粗糙度写入材质读取的绿色通道。',
    intro: '粗糙度控制反射高光的扩散程度。给同一个物体一张从左到右变化的粗糙度贴图，便于在相同光照下比较。',
    detail: '在画面与材质中选择 PBR Roughness，固定镜头和主光，旋转模型检查高光。教程中的绿色表示数据值。',
    formula: 'G = clamp(pow(u, k), 0.04, 1)',
    pitfall: '不要把显示出来的绿色当成材质底色。PBR 使用 G 分量读取线性粗糙度。',
    exercise: '把粗糙度换成同心圆条带，用侧光观察不同区域。',
    change: '将一个标量场打包到指定材质通道。',
    expected: '从左到右逐渐变亮的绿色纹理。',
    steps: [
      { title: '建立梯度', body: '从左到右输出线性灰度作为参照，确认横坐标从零变到一，两侧分别对应最光滑和最粗糙。' },
      { title: '调整分布', body: '通过幂次改变数值在中间区域的分布，限制下限以避免极端值。观察灰度变化集中在哪一侧。' },
      { title: '写入绿色', body: '只向绿色通道写入粗糙度，保持另外两个分量为零。切换到材质预览时检查高光扩散范围。' },
    ],
    references: [],
    experiment: { parameter: '粗糙度指数', before: '1', after: '4', expected: '低粗糙度区域向右扩展。' },
    start: 1,
    target: 4,
    step: 0.01,
    views: ['vec3f(uv.x)', 'vec3f(rough)'],
    source: `fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 1.0;
  let rough = clamp(pow(uv.x,amount),0.04,1.0);
  return vec4f(vec3f(0.0,rough,0.0),1.0);
}`,
  },
  {
    id: 'material-emission',
    stage: 10,
    title: '自发光遮罩',
    goal: '为模型生成独立的发光纹理。',
    intro: '自发光贴图描述表面自身发出的颜色。把灯带的形状和颜色分开，便于把同一张遮罩用于不同外观。',
    detail: '在新草稿选择 PBR Emissive，调低主光强度，观察暗面灯带。这里的柔光来自纹理内部的距离衰减。',
    formula: 'glow = exp(−k × abs(v − path(u)))',
    pitfall: '发光贴图不会自动为邻近几何体布光，也不会自动生成屏幕后期泛光。',
    exercise: '在 Buffer A 生成另一组灯带，使用 PBR Multi 单独指定自发光来源。',
    change: '用局部距离控制发光带的宽度。',
    expected: '一条青色波形灯带穿过深色区域。',
    steps: [
      { title: '设计路径', body: '按横向坐标计算灯带中心高度，用竖直坐标减去高度得到偏移。先看明暗分界是否连续。' },
      { title: '构造遮罩', body: '对偏移取绝对值，再以指数函数向两侧衰减。灰度图中白色区域将成为发光最强的部分。' },
      { title: '加入色彩', body: '对窄亮芯和宽光晕使用不同衰减率，让中心偏白而边缘偏青。检查暗面是否仍可以辨认。' },
    ],
    references: [],
    experiment: { parameter: '发光衰减', before: '18', after: '70', expected: '灯带外围变窄，中心亮度保留。' },
    start: 18,
    target: 70,
    step: 1,
    views: ['vec3f(step(0.0,h))', 'vec3f(glow)'],
    source: `fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 18.0;
  let h = uv.y-0.5-0.18*sin(uv.x*12.56637+iTime);
  let glow = exp(-abs(h)*amount);
  return vec4f(vec3f(0.06,0.8,1.0)*glow+vec3f(pow(glow,4.0)),1.0);
}`,
  },
  {
    id: 'material-hdr',
    stage: 10,
    title: 'HDR 环境与曝光',
    goal: '理解高亮值压缩和环境光的区别。',
    intro: '高动态范围数据可以超过一。示例用解析光斑模拟一束高亮光源，先在着色器内部保留强度，再映射到屏幕。',
    detail:
      '此处无需外部文件。在 Web 新草稿的画面与材质中加载自己的 2:1 Radiance HDR，选择 PBR 并转动模型观察环境反射。',
    formula: 'mapped = 1 − exp(−radiance × exposure)',
    pitfall: '示例的曝光只改变输出画面。加载的 HDR 环境仅在本次会话生效，不会打包进 HYA。',
    exercise: '让左右两半分别显示直接截断和曝光压缩，观察亮部层次。',
    change: '在写入显示纹理前映射大于一的亮度。',
    expected: '天空渐变中有一团暖色高光，周围保留亮度过渡。',
    steps: [
      {
        title: '建立环境底色',
        body: '模拟天空与地面两种色温，用高度平滑过渡。先检查中低亮度颜色，给高光留出显示空间。',
      },
      { title: '保留高亮', body: '加入峰值超过一的光斑。直接输出时超过显示范围的颜色会被截断，中心出现一块平坦白色。' },
      {
        title: '压缩亮度',
        body: '用负指数将任意非负强度映射到零和一之间。比较不同曝光时，中心附近的颜色是否还能区分。',
      },
    ],
    references: [],
    experiment: { parameter: '曝光倍率', before: '0.4', after: '1.8', expected: '暗部细节变亮，光斑看起来更大。' },
    start: 0.4,
    target: 1.8,
    step: 0.01,
    views: ['sky', 'hdr'],
    source: `fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 0.4;
  let sky = mix(vec3f(0.22,0.1,0.05),vec3f(0.18,0.6,1.5),smoothstep(-0.4,0.4,p.y));
  let q = p-vec2f(0.4,0.24);
  let hdr = sky+vec3f(14.0,6.0,1.4)*exp(-10.0*dot(q,q));
  return vec4f(1.0-exp(-hdr*amount),1.0);
}`,
  },
  {
    id: 'material-glb',
    stage: 10,
    title: 'GLB 模型验收',
    goal: '用检查纹理定位模型接缝和拉伸。',
    intro: '圆点网格能暴露 UV 拉伸，非对称标记能分辨翻转。先在画布生成已知正确的纹理，再把它应用到自己的模型。',
    detail: '在 Web 的画面与材质中导入 GLB，选择基础材质并开启线框。工具合并当前场景的节点变换，可逐个检查不同部位。',
    formula: 'q = fract(uv × N) − 0.5',
    pitfall: '使用不超过 32 MiB、带 TEXCOORD_0 的未压缩三角形图元。当前预览不载入原材质和动画，文件仅本次会话有效。',
    exercise: '比较内置球体和自己的模型，记录圆点被拉成椭圆的区域。',
    change: '用可定向的圆点标记检查 UV 展开。',
    expected: '每格包含一个圆点和左上角的橙色标记。',
    steps: [
      {
        title: '生成局部坐标',
        body: '对两个轴分别取小数并移到格子中心。用双色显示每格的方向，检查整个纹理是否连续平铺。',
      },
      {
        title: '绘制圆点',
        body: '在每个单元内用相同半径构造圆点。映射到模型后，如果两个轴缩放不同，圆点就会变成椭圆。',
      },
      { title: '标记朝向', body: '在左上角加上醒目的橙色标记。结合模型线框查看相邻三角形是否镜像，区分接缝和拉伸。' },
    ],
    references: [],
    experiment: {
      parameter: '检查贴图密度',
      before: '5',
      after: '12',
      expected: '单位 UV 内的标记增多，可以检查更小的面。',
    },
    start: 5,
    target: 12,
    step: 1,
    views: ['vec3f(q+0.5,0.15)', 'vec3f(disc)'],
    source: `fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 5.0;
  let q = fract(uv*amount)-0.5;
  let disc = 1.0-smoothstep(0.26,0.29,length(q));
  let corner = q.x < -0.26 && q.y > 0.26;
  return vec4f(select(vec3f(0.035,0.09,0.13)+disc*vec3f(0.18,0.76,0.68),vec3f(1.0,0.45,0.08),corner),1.0);
}`,
  },
  {
    id: 'workflow-passes',
    stage: 11,
    title: '多 Pass 与中间纹理',
    goal: '在 Buffer A 生成高度，交给 Image 着色。',
    intro: '把生成数据和显示结果分成两个 Pass。Buffer A 输出灰度高度，Image 的 iChannel0 已绑定这张中间纹理。',
    detail: '在新草稿切换到 Buffer A 检查高度场，再回到 Image。用相邻像素的高度差估计横向坡度，给波峰加亮边。',
    formula: 'slope = h(uv + vec2(1 / width, 0)) − h(uv)',
    pitfall: '采样偏移按输入通道分辨率计算。把像素数当成归一化坐标会跨过整张贴图。',
    exercise: '增加另一方向的邻域采样，让边缘增强不再偏向单一方向。',
    change: '建立一个不依赖历史帧的双 Pass 工程。',
    expected: '波纹高度场映射为蓝绿色，沿横向出现亮边。',
    steps: [
      {
        title: '确认绑定',
        body: '先将通道的红色分量直接输出为灰度，与 Buffer A 的缩略图对照，确认每个像素读到了正确高度。',
      },
      {
        title: '计算邻域差',
        body: '用输入纹理宽度的倒数向右移动一个像素，显示两次采样差的绝对值。变化越快的地方越亮。',
      },
      {
        title: '合成亮边',
        body: '把高度用于底色插值，再把正向高度差按倍率加回。调节增益只会改变边缘强度，不会改变波长。',
      },
    ],
    references: [],
    experiment: { parameter: '坡度增益', before: '4', after: '20', expected: '波纹的左右边缘对比更强。' },
    start: 4,
    target: 20,
    step: 1,
    views: ['vec3f(h)', 'vec3f(abs(slope)*amount)'],
    baseId: 'feedback',
    buffer:
      'fn mainImage(fragCoord: vec2f) -> vec4f {\n  let uv = fragCoord/iResolution.xy;\n  let h = 0.5+0.5*cos(42.0*length(uv-0.5)-iTime);\n  return vec4f(vec3f(h),1.0);\n}',
    source: `fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 4.0;
  let h = channel0(uv).r;
  let dx = vec2f(1.0/max(iChannelResolution[0].x,1.0),0.0);
  let slope = channel0(uv+dx).r-h;
  return vec4f(mix(vec3f(0.03,0.07,0.18),vec3f(0.08,0.68,0.64),h)+vec3f(max(slope,0.0)*amount),1.0);
}`,
  },
  {
    id: 'workflow-profile',
    stage: 11,
    title: '测量每帧开销',
    goal: '固定输入并比较两种循环规模的耗时。',
    intro: '逐像素循环的成本随像素数和迭代次数变化。示例累加不同频率的波纹，除以样本数以便比较细节。',
    detail:
      '在 Web 新草稿的调试面板记录基准。保持分辨率和相机一致，分别运行 8 次与 32 次循环，预热后比较帧耗时和图像。',
    formula: '总迭代次数 = 宽 × 高 × layers',
    pitfall: '迭代次数是工作量估计。实际耗时还受编译器、缓存和 GPU 调度影响，不能直接换算为毫秒。',
    exercise: '分别测试原尺寸和半尺寸，将耗时与画面损失记在一起。',
    change: '为可控工作量建立可复现的测量条件。',
    expected: '多层波形相互叠加，中心纹理细节随层数增加。',
    steps: [
      { title: '先看一层', body: '把横向和纵向坐标组合成一组波，检查单层图案的方向。后续比较都固定画布尺寸与时间。' },
      {
        title: '累计样本',
        body: '在循环中改变频率并累积亮度，先看未经归一化的结果。大片白色可能是累加过亮产生的截断。',
      },
      {
        title: '归一化再计时',
        body: '将和除以层数后再着色，让两档亮度尺度一致。多测几轮，避免把首次编译或窗口切换算进每帧成本。',
      },
    ],
    references: [],
    experiment: { parameter: '采样层数', before: '8', after: '32', expected: '细小条纹增多，可在工作台实测成本变化。' },
    start: 8,
    target: 32,
    step: 1,
    views: ['vec3f(0.5+0.5*sin(phase))', 'vec3f(sum*0.25)'],
    baseId: 'performance',
    source: `fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 8.0;
  let phase = p.x*3.0+sin(4.0*p.y);
  var sum = 0.0;
  for(var i=1; i<=i32(amount); i++){
    sum += 0.5+0.5*sin(f32(i)*phase+cos(f32(i)*p.y));
  }
  let value = sum/amount;
  return vec4f(mix(vec3f(0.05,0.02,0.21),vec3f(0.95,0.5,0.14),smoothstep(0.32,0.72,value)),1.0);
}`,
  },
  {
    id: 'workflow-debug',
    stage: 11,
    title: '表达式与像素调试',
    goal: '通过中间量定位边界和颜色截断。',
    intro: '距离场出现异常时，先判断是几何位置错了还是颜色映射错了。分开输出距离、遮罩和最终颜色能缩小排查范围。',
    detail: 'Web 新草稿中打开调试面板，把光标放到 return 行，分别查看 d 和 mask。放大边界并用取色器对照内外两个像素。',
    formula: 'mask = 1 − smoothstep(−w, w, d)',
    pitfall: 'Image 的显示结果会截断超范围分量。观察带符号距离时应先做偏移，或在浮点 Buffer 中检查。',
    exercise: '给遮罩加一个偏置，用灰度预览找出轮廓偏移的原因。',
    change: '逐层隔离数值、覆盖率和颜色输出。',
    expected: '青色菱形带有可调的柔边，中心与外侧颜色差异明显。',
    steps: [
      { title: '编码中间值', body: '将距离加零点五后显示，灰度中点对应距离为零的轮廓。先确认内部更暗、外部更亮。' },
      { title: '隔离遮罩', body: '把遮罩同时写到三个颜色分量，沿边界放大观察。灰色区域的宽度对应平滑过渡的范围。' },
      {
        title: '检查输出',
        body: '恢复两个颜色端点，用遮罩混合。比较内侧、外侧和边界三处像素，确认没有额外的颜色偏移。',
      },
    ],
    references: [],
    experiment: {
      parameter: '边界半宽',
      before: '0.02',
      after: '0.24',
      expected: '灰度过渡区变宽，形状中心保持不变。',
    },
    start: 0.02,
    target: 0.24,
    step: 0.01,
    views: ['vec3f(0.5+d)', 'vec3f(mask)'],
    baseId: 'sdf',
    source: `fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 0.02;
  let d = abs(p.x)+abs(p.y)-0.65;
  let mask = 1.0-smoothstep(-amount,amount,d);
  return vec4f(mix(vec3f(0.04,0.06,0.15),vec3f(0.17,0.92,0.77),mask),1.0);
}`,
  },
  {
    id: 'workflow-loop',
    stage: 11,
    title: '无缝循环与相位',
    goal: '让运动在指定秒数后回到起点。',
    intro: '把时间转换成一圈的相位，余弦和正弦分别给出横纵坐标。周期开始与结束时，位置和运动方向都能连续衔接。',
    detail: '在时间轴设置 0 到 4 秒循环。把周期改为 3 秒后仍保留原区间，观察跳变，再把区间同步缩短到 3 秒。',
    formula: 'θ = 2π × fract(iTime / period)',
    pitfall: '单独对时间取小数会产生锯齿跳变。需要让所有变化分量都以相容的周期回到起点。',
    exercise: '加一个以半周期呼吸的光环，检查它与公转能否同时闭合。',
    change: '让两个坐标共享同一相位。',
    expected: '光点沿一条闭合椭圆轨道运动。',
    steps: [
      {
        title: '把时间归一化',
        body: '计算一个周期内的进度，用横向渐变显示进度回绕。注意从一跳回零的瞬间会发生不连续。',
      },
      {
        title: '转换为圆周运动',
        body: '把相位送入正弦和余弦得到二维坐标，分别调整两轴半径。光点绕行一周后会回到同一位置。',
      },
      {
        title: '检验首尾',
        body: '叠加固定轨道作为参照，比较零秒和一个周期时的光点位置，再检查相邻帧是否保持相同运动方向。',
      },
    ],
    references: [],
    experiment: { parameter: '周期（秒）', before: '4', after: '3', expected: '每圈缩短一秒，轨道形状保持不变。' },
    start: 4,
    target: 3,
    step: 0.1,
    views: ['vec3f(fract(uv.x-progress))', 'vec3f(spot)'],
    baseId: 'animation',
    source: `fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 4.0;
  let progress = fract(iTime/amount);
  let a = progress*6.2831853;
  let q = p/vec2f(0.85,0.48);
  let spot = exp(-12.0*length(q-vec2f(cos(a),sin(a))));
  let orbit = exp(-55.0*abs(length(q)-1.0));
  return vec4f(vec3f(0.1,0.55,0.73)*orbit+vec3f(1.0,0.62,0.12)*spot*2.0,1.0);
}`,
  },
  {
    id: 'workflow-hya',
    stage: 11,
    title: '导出实时 HYA 素材',
    goal: '检查透明背景、循环和播放器参数。',
    intro: 'HYA 可以保存实时着色器及其参数。示例在圆环外写入零透明度，保留可调颜色，并用四秒周期控制半径。',
    detail:
      '转入 Web 新草稿，选择导出菜单中的 HYA。先用 512 × 512、四秒循环预览首尾差异，再尝试持续播放。宽和高各自最多 2048。',
    formula: 'α = 1 − smoothstep(w, w + 0.02, |length(p) − r|)',
    pitfall: '持续播放没有固定终点。场景材质、实时音频不会随文件导出，HYA 也不能回导为工程，请单独保存源工程。',
    exercise: '导出透明封面，换深浅两种背景检查边缘，再验证颜色参数是否保留。',
    change: '从着色器输出到播放器预览完成一次交付。',
    expected: '带透明背景的蓝绿色圆环以四秒为周期呼吸。',
    steps: [
      {
        title: '检查运动范围',
        body: '把四秒时间换成一圈相位，用正弦改变半径。先显示圆盘，确认最宽状态没有被画布裁掉。',
      },
      {
        title: '检查透明通道',
        body: '用径向距离的绝对值画出环带，单独预览灰度透明度。黑色区域应完全透明，白色区域应不透明。',
      },
      {
        title: '交付并保留工程',
        body: '把颜色槽和遮罩分别写入颜色与透明通道。导出时确认预览结果，并保存可继续修改的工程副本。',
      },
    ],
    references: [],
    experiment: { parameter: '圆环半宽', before: '0.04', after: '0.16', expected: '发光区域变宽，外部仍然透明。' },
    start: 0.04,
    target: 0.16,
    step: 0.01,
    views: ['vec3f(step(length(p),r))', 'vec3f(mask)'],
    source: `// @color Ring #22eaca
fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord/iResolution.xy;
  let p = (2.0*fragCoord-iResolution.xy)/iResolution.y;
  let amount = 0.04;
  let r = 0.55+0.12*sin(iTime*1.5707963);
  let d = abs(length(p)-r);
  let mask = 1.0-smoothstep(amount,amount+0.02,d);
  return vec4f(iParams[0].rgb*(0.65+0.35*cos(d*14.0)),mask);
}`,
  },
];
export const advancedById = new Map(advancedLessons.map((lesson) => [lesson.id, lesson]));
