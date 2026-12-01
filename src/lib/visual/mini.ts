/**
 * The small walnut drawings of shelves (the shelf cards and "Add a shelf"):
 * how big each cube is, so every drawing fits the same box. Templates up to
 * 5×5 keep 11–12 px cubes; a wide or tall shelf (up to 20 × 20) shrinks to
 * fit instead of pushing its card's name aside. Pure TypeScript.
 */

/** The most room a drawing takes, its 4 px frame included (px). */
export const MINI_BOX = 72;
const FRAME = 8;

export type MiniSize = { cell: number; gap: number; width: number; height: number };

/**
 * `cubeRows` × `cols` cubes, each `widthRatio` times wider than tall (1.25
 * for crates and boxes). Whole pixels while cubes are 5 px or more, so their
 * edges stay crisp.
 */
export function miniSize(cubeRows: number, cols: number, widthRatio = 1): MiniSize {
  const rows = Math.max(1, cubeRows);
  const columns = Math.max(1, cols);
  // 2 px between cubes; 1 px once there are many of them.
  const gap = Math.max(rows, columns) > 8 ? 1 : 2;
  const room = MINI_BOX - FRAME;
  const fit = Math.min(12, (room - (columns - 1) * gap) / (columns * widthRatio), (room - (rows - 1) * gap) / rows);
  const cell = fit >= 5 ? Math.floor(fit) : fit;
  return {
    cell,
    gap,
    width: columns * cell * widthRatio + (columns - 1) * gap + FRAME,
    height: rows * cell + (rows - 1) * gap + FRAME,
  };
}
