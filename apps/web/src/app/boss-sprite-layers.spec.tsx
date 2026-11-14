import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  BossSpriteLayers,
  defaultBossSpriteLayer,
  type BossSpriteLayer,
} from './boss-sprite-layers';
import { BossSpriteControls } from './catalog/boss-sprite-controls';

const imageUrl =
  '/api/v1/public/media/10000000-0000-4000-8000-000000000001.gif';
describe('boss character layers', () => {
  it('disables retained effects and rejects unsafe colors at the renderer boundary', () => {
    const layer = {
      ...defaultBossSpriteLayer,
      borderWidth: 7.2,
      borderColor: 'url(https://untrusted.example)',
      backgroundEnabled: false,
      backgroundColor: '#112233',
      gradientEnabled: true,
      gradientColor: '#985bff',
      shadowEnabled: false,
      shadowColor: '#000000',
      shadowBlur: 20,
    };
    const html = renderToStaticMarkup(
      <BossSpriteLayers layers={[layer]}>
        <span>Disabled effects</span>
      </BossSpriteLayers>,
    );
    expect(html).not.toContain('linear-gradient');
    expect(html).not.toContain('drop-shadow');
    expect(html).not.toContain('untrusted.example');
    expect(html).toContain('border:1cqh solid #ffffff');
  });
  it('renders scaled character borders, clipping, gradients and silhouette shadows', () => {
    const layer = {
      ...defaultBossSpriteLayer,
      radius: 25,
      borderWidth: 7.2,
      borderColor: '#abcdef',
      backgroundEnabled: true,
      backgroundColor: '#112233',
      gradientEnabled: true,
      gradientColor: '#985bff',
      gradientAngle: 45,
      shadowEnabled: true,
      shadowColor: '#000000',
      shadowX: 7.2,
      shadowY: 14.4,
      shadowBlur: 21.6,
    };
    const html = renderToStaticMarkup(
      <BossSpriteLayers layers={[layer]}>
        <span>Styled</span>
      </BossSpriteLayers>,
    );
    expect(html).toContain('border-radius:25%');
    expect(html).toContain('overflow:hidden');
    expect(html).toContain('border:1cqh solid #abcdef');
    expect(html).toContain('linear-gradient(45deg, #112233, #985bff)');
    expect(html).toContain('drop-shadow(1cqh 2cqh 3cqh #000000)');
    const controls = renderToStaticMarkup(
      <BossSpriteControls
        layers={[layer]}
        selectedId={layer.id}
        busy={false}
        onSelect={() => {}}
        onChange={() => {}}
        onUploadImage={async () => {}}
      />,
    );
    expect(controls).toContain('ТОЛЩИНА РАМКИ');
    expect(controls).toContain('ТЕНЬ ПО СИЛУЭТУ');
    expect(controls).toContain('ПОДЛОЖКА СЛОЯ');
  });
  it('renders character anchors and offers them in the shared editor', () => {
    const layer = {
      ...defaultBossSpriteLayer,
      x: 50,
      y: 90,
      width: 40,
      height: 20,
      anchorX: 'center' as const,
      anchorY: 'bottom' as const,
    };
    const html = renderToStaticMarkup(
      <BossSpriteLayers layers={[layer]}>
        <span>Anchored boss</span>
      </BossSpriteLayers>,
    );
    expect(html).toContain('left:30%;top:70%;width:40%;height:20%');
    const controls = renderToStaticMarkup(
      <BossSpriteControls
        layers={[layer]}
        selectedId={layer.id}
        busy={false}
        onSelect={() => {}}
        onChange={() => {}}
        onUploadImage={async () => {}}
      />,
    );
    expect(controls).toContain('ПРИВЯЗКА ПО ГОРИЗОНТАЛИ');
    expect(controls).toContain('ПРИВЯЗКА ПО ВЕРТИКАЛИ');
  });
  it.each(['contain', 'cover', 'fill'] as const)(
    'applies %s to the main boss image independent of page CSS',
    (imageFit) => {
      const image = (
        // Native image is intentional: this checks the OBS renderer's sizing.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageUrl}
          alt="Boss artwork"
          style={{ width: '30%', opacity: 0.8 }}
        />
      );
      const html = renderToStaticMarkup(
        <BossSpriteLayers layers={[{ ...defaultBossSpriteLayer, imageFit }]}>
          {image}
        </BossSpriteLayers>,
      );
      expect(html).toContain(`object-fit:${imageFit}`);
      expect(html).toContain('width:100%');
      expect(html).toContain('height:100%');
      expect(html).toContain('opacity:0.8');
      expect(html).toContain('alt="Boss artwork"');
      expect(image.props.style.width).toBe('30%');
    },
  );
  it('exposes image fit for the main boss as well as decorative layers', () => {
    const html = renderToStaticMarkup(
      <BossSpriteControls
        layers={[{ ...defaultBossSpriteLayer, imageFit: 'cover' }]}
        selectedId="main-boss"
        busy={false}
        onSelect={() => undefined}
        onChange={() => undefined}
        onUploadImage={async () => undefined}
      />,
    );
    expect(html).toContain('МАСШТАБИРОВАНИЕ СЛОЯ');
    expect(html).toContain('value="cover" selected=""');
    expect(html).not.toContain(
      'Загрузите изображение, чтобы этот слой появился',
    );
  });
  it('preserves legacy output without a layer document', () => {
    expect(
      renderToStaticMarkup(
        <BossSpriteLayers>
          <span>Legacy boss</span>
        </BossSpriteLayers>,
      ),
    ).toBe('<span>Legacy boss</span>');
  });
  it('renders the main boss and uploaded image with geometry, rotation and stacking', () => {
    const html = renderToStaticMarkup(
      <BossSpriteLayers
        layers={[
          { ...defaultBossSpriteLayer, width: 70, opacity: 0.8 },
          {
            id: 'decor',
            kind: 'image',
            imageUrl,
            imageFit: 'cover',
            x: 15,
            y: 20,
            width: 25,
            height: 30,
            rotation: 45,
            zIndex: 30,
          },
        ]}
      >
        <span>Boss</span>
      </BossSpriteLayers>,
    );
    expect(html).toContain('data-sprite-layer="main-boss"');
    expect(html).toContain('width:70%');
    expect(html).toContain('opacity:0.8');
    expect(html).toContain('rotate(45deg)');
    expect(html).toContain('z-index:30');
    expect(html).toContain(imageUrl);
    expect(html).toContain('object-fit:cover');
  });
  it('shows only layers matching idle/hit/death and hides disabled or unsafe images', () => {
    const layers: BossSpriteLayer[] = [
      { ...defaultBossSpriteLayer, when: 'idle' },
      { id: 'hit-layer', kind: 'image', imageUrl, when: 'hit' },
      { id: 'death-layer', kind: 'image', imageUrl, when: 'death' },
      { id: 'hidden', kind: 'image', imageUrl, visible: false },
      { id: 'unsafe', kind: 'image', imageUrl: 'javascript:alert(1)' },
    ];
    for (const state of ['idle', 'hit', 'death'] as const) {
      const html = renderToStaticMarkup(
        <BossSpriteLayers layers={layers} state={state}>
          <span>Boss</span>
        </BossSpriteLayers>,
      );
      expect(html).toContain(
        `data-sprite-layer="${state === 'idle' ? 'main-boss' : `${state}-layer`}"`,
      );
      for (const other of ['idle', 'hit', 'death'].filter(
        (value) => value !== state,
      ))
        expect(html).not.toContain(
          `data-sprite-layer="${other === 'idle' ? 'main-boss' : `${other}-layer`}"`,
        );
      expect(html).not.toContain('javascript:');
      expect(html).not.toContain('data-sprite-layer="hidden"');
    }
  });
});
