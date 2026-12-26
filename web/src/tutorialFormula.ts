import { Plot, type Diagrams, demo, smooth } from './tutorialPlots/drawing.js';
import { geometry } from './tutorialPlots/geometry.js';
import { fields } from './tutorialPlots/fields.js';
import { scene } from './tutorialPlots/scene.js';
import { inputs } from './tutorialPlots/inputs.js';
import { advanced } from './tutorialPlots/advanced.js';

const edge = demo(
  '过渡半宽 aa',
  0.005,
  0.33,
  0.07,
  '',
  (p, w) => {
    const { ctx } = p;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, 720, 212);
    ctx.font = '20px monospace';
    ctx.fillStyle = '#d4e0ef';
    const coverage = (d: number) => 1 - smooth((d + w) / (2 * w));
    // Both panels sample the same linear edge. One cell changes d by 0.02 or 0.05.

    ctx.fillText('hard · step', 31, 32);
    ctx.fillText('soft · aa = ' + w.toFixed(3), 389, 32);
    for (let y = 0; y < 14; y++) {
      for (let x = 0; x < 30; x++) {
        const d = 0.05 * (6.5 - y) - 0.02 * (x - 14.5);
        const a = coverage(d);
        ctx.fillStyle = d < 0 ? '#4de6b3' : '#060e24';
        ctx.fillRect(31 + x * 10, 48 + y * 10, 9, 9);
        ctx.fillStyle = `rgb(${6 + 71 * a},${14 + 216 * a},${36 + 143 * a})`;
        ctx.fillRect(389 + x * 10, 48 + y * 10, 9, 9);
      }
    }
    return (
      '同一段斜边放大后，每格代表一个像素。向右一格，d 减少 0.02，向上一格，d 增加 0.05，所以 fwidth(d) = 0.07。拖动滑块调整右图的过渡半宽 aa，当前为 ' +
      w.toFixed(3) +
      '。左图始终使用硬阈值。'
    );
  },
  0.001,
);
export const diagrams: Diagrams = { ...geometry, ...fields, ...scene, ...inputs, ...advanced, functions: edge };

export const diagramSearchText = new Map(
  Object.entries(diagrams).map(([id, plot]) => [id, plot.label + ' ' + (plot.explanation ?? '')]),
);

// The diagrams are independent of project state and also work without WebGPU.
export function formulaDiagram(id: string,lesson?:{root:HTMLElement;fraction():number;setFraction(x:number):boolean}) {
  const example = diagrams[id];
  if (!example) return;
  const figure = document.createElement('figure');
  figure.className = 'lesson-plot';
  if (example.explanation) {
    const explanation = document.createElement('p');
    explanation.textContent = example.explanation;
    figure.append(explanation);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = example === edge ? 212 : 360;
  canvas.setAttribute('aria-hidden', 'true');
  const plot = new Plot(canvas.getContext('2d')!);
  const caption = document.createElement('figcaption');
  caption.id = 'lesson-plot-result';
  const label = document.createElement('label');
  label.htmlFor = 'lesson-plot-input';
  label.textContent = example.label;
  const output = document.createElement('output');
  output.htmlFor.add(label.htmlFor);
  label.append(output);
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.id = label.htmlFor;
  slider.setAttribute('aria-label', example.label);
  slider.setAttribute('aria-describedby', caption.id);
  slider.min = String(example.min);
  slider.max = String(example.max);
  slider.step = String(example.step);
  const key = 'shaderlab.tutorial.plot.v1.' + id;
  slider.value = String(example.start);
  try {
    const saved = localStorage.getItem(key);
    if (saved !== null && Number.isFinite(Number(saved))) slider.value = saved;
  } catch {
    /* Reading remains available without storage. */
  }
  figure.append(canvas, label, slider, caption);
  const draw = () => {
    const value = slider.valueAsNumber;
    if (example !== edge) plot.clear();
    caption.textContent = example.draw(plot, value);
    output.value = slider.value;
  };
  const linked=document.createElement('input')
  if(lesson){
    linked.type='checkbox'
    const toggle=document.createElement('label')
    toggle.append(linked,' 联动实验（按各自范围的比例映射，编辑代码时暂停）')
    figure.append(toggle)
    const refresh=()=>{
      if(!linked.checked)return
      slider.value=String(example.min+(example.max-example.min)*lesson.fraction());draw()
    }
    linked.onchange=refresh
    lesson.root.addEventListener('lesson-adjust',refresh)
  }
  slider.oninput = () => {
    if(linked.checked)lesson?.setFraction((+slider.value-example.min)/(example.max-example.min))
    draw();
    try {
      localStorage.setItem(key, slider.value);
    } catch {
      /* Standalone illustration. */
    }
  };
  draw();
  return figure;
}
