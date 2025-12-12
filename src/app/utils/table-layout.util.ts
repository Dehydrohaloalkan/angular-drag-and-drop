import { CARD_CONSTANTS } from './canvas.constants';

/**
 * Утилиты для позиционирования карточек в табличном режиме
 */
export class TableLayoutUtil {
  /**
   * Вычисляет позицию карточки в табличном режиме
   */
  static getTableCardPosition(
    index: number,
    totalCards: number
  ): { x: number; y: number } {
    const { WIDTH: cardWidth, HEIGHT: cardHeight, GAP: gap } = CARD_CONSTANTS;

    const cols = Math.ceil(Math.sqrt(totalCards * 1.5));
    const col = index % cols;
    const row = Math.floor(index / cols);
    const rows = Math.ceil(totalCards / cols);
    const totalWidth = cols * cardWidth + (cols - 1) * gap;
    const totalHeight = rows * cardHeight + (rows - 1) * gap;
    const cardX = col * (cardWidth + gap);
    const cardY = row * (cardHeight + gap);
    const centerX = -totalWidth / 2 + cardWidth / 2;
    const centerY = -totalHeight / 2 + cardHeight / 2;

    return {
      x: centerX + cardX,
      y: centerY + cardY,
    };
  }
}

