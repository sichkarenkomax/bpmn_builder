import { describe, expect, it } from 'vitest';

import { boxOf, intersects } from './render-culling';

describe('render culling', () => {
  const view = { x: 0, y: 0, width: 100, height: 100 };

  it('считает пересечение с запасом', () => {
    expect(intersects({ x: 10, y: 10, width: 20, height: 20 }, view)).toBe(true);
    expect(intersects({ x: 120, y: 10, width: 20, height: 20 }, view)).toBe(false);
    expect(intersects({ x: 120, y: 10, width: 20, height: 20 }, view, 25)).toBe(true);
  });

  it('строит рамку по waypoints связи', () => {
    expect(
      boxOf({
        waypoints: [
          { x: 20, y: 30 },
          { x: 80, y: 10 },
        ],
      }),
    ).toEqual({ x: 20, y: 10, width: 60, height: 20 });
  });

  it('возвращает null без геометрии', () => {
    expect(boxOf({})).toBeNull();
  });
});
