// NativeScript cannot mount Web Components. Capture the UI library's SVGs
// at 3x for the existing native image buttons. Run after npm run build.
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runEditorBrowserScenario} from '../../scripts/editor-e2e/browserDriver.mjs';

const root = resolve(import.meta.dirname, '../..');
const output = resolve(root, 'mobile/resources/gallery-actions');
const names = {
  new: 'plus', import: 'upload', tutorial: 'file-text', practice: 'code',
  'restore-draft': 'undo', search: 'search', trash: 'trash', more: 'more-horizontal',
  fullscreen: 'expand', 'fullscreen-exit': 'fullscreen-exit', star: 'star',
  'star-selected': 'star', camera: 'camera', keyboard: 'gamepad', video: 'play',
  check: 'check', edited: 'edit', image: 'image', undo: 'undo', redo: 'redo',
  previous: 'arrow-left', next: 'arrow-right', up: 'arrow-up', down: 'arrow-down',
  external: 'external-link',
};
await runEditorBrowserScenario({
  root, route: 'web/app-dist/index.html#gallery', downloadDirectory: resolve(root,'mobile/artifacts'),
  readinessExpression: '!!customElements.get("hy-icon")',
  scenario: async ({evaluate}) => {
    const icons = await evaluate(`(async () => {
      const result = [];
      for (const [id, name] of Object.entries(${JSON.stringify(names)})) {
        const icon = document.createElement('hy-icon');
        icon.name = name;
        const svg = icon.shadowRoot.querySelector('svg').cloneNode(true);
        if (!svg.childElementCount) throw Error('Unknown UI icon: ' + name);
        const color = ({search:'#a9add4', trash:'#bdc1e5', 'star-selected':'#75e4cf', check:'#75e4cf', edited:'#ffc36d'})[id] || '#eef0ff';
        svg.setAttribute('stroke', color);
        if (id === 'star-selected') svg.setAttribute('fill', color);
        svg.setAttribute('width', '72'); svg.setAttribute('height', '72');
        const source = new XMLSerializer().serializeToString(svg);
        const image = new Image();
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source);
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 72;
        canvas.getContext('2d').drawImage(image, 0, 0);
        result.push({id, source, png:canvas.toDataURL().split(',')[1]});
      }
      return result;
    })()`);
    for (const {id, source, png} of icons) {
      writeFileSync(resolve(output,id+'.svg'),source+'\n');
      writeFileSync(resolve(output,id+'.png'),Buffer.from(png,'base64'));
    }
    console.log('Captured '+icons.length+' Haiyue UI icons');
  }
});
