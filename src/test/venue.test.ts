import { describe, expect, it } from 'vitest';
import { venues } from '../screens/Venue';

describe('Меню заведений', () => {
  const v = venues().find((x) => x.id === 'skuratov-msk')!;
  it('Skuratov есть и помечен «в разработке»', () => {
    expect(v.inDevelopment).toBe(true);
    expect(v.items.length).toBeGreaterThan(40);
  });
  it('у напитков есть выбор объёма и молока', () => {
    const latte = v.items.find((i) => i.name === 'Латте')!;
    expect(new Set(latte.variants.map((x) => x.size)).size).toBe(3);
    expect(new Set(latte.variants.map((x) => x.milk)).size).toBe(5);
  });
  it('неизвестные значения не превращены в ноль, а позиции без данных не помечены проверенными', () => {
    for (const i of v.items) for (const x of i.variants) {
      if (x.status === 'missing') expect(x.nutrition).toBeNull();
      if (x.status === 'checked') expect(x.nutrition).not.toBeNull();
    }
    expect(v.addons.every((a) => a.nutrition === null)).toBe(true);
  });
  it('напитки с неподтверждённой привязкой не считаются проверенными', () => {
    const halva = v.items.find((i) => i.name === 'Латте с халвой')!;
    expect(halva.variants.every((x) => x.status !== 'checked')).toBe(true);
  });
  it('эспрессо-тоника и малинового латте в зимнем меню нет', () => {
    expect(v.items.some((i) => /тоник|малинов/i.test(i.name))).toBe(false);
  });
});
