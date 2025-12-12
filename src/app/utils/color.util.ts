/**
 * Утилиты для работы с цветами
 */
export class ColorUtil {
  /**
   * Вычисляет контрастный цвет текста на основе цвета фона
   */
  static getContrastTextColor(backgroundColor: string): string {
    if (!backgroundColor) return '#000000';

    // Удаляем # если есть
    const hex = backgroundColor.replace('#', '');

    // Конвертируем в RGB
    const r = parseInt(hex.substr(0, 2), 16);
    const g = parseInt(hex.substr(2, 2), 16);
    const b = parseInt(hex.substr(4, 2), 16);

    // Вычисляем яркость по формуле W3C
    const brightness = (r * 299 + g * 587 + b * 114) / 1000;

    // Возвращаем черный или белый в зависимости от яркости
    return brightness > 128 ? '#000000' : '#ffffff';
  }

  /**
   * Извлекает цвет из события colorpicker
   */
  static extractColorFromEvent(event: any, fallbackColor: string = '#ffffff'): string {
    if (typeof event === 'string') {
      return event;
    }

    if (event && typeof event === 'object') {
      if (event.value) {
        return event.value;
      }
      if (event.hex) {
        return event.hex;
      }
      if (event.rgb) {
        // Конвертируем RGB в hex
        const r = event.rgb.r.toString(16).padStart(2, '0');
        const g = event.rgb.g.toString(16).padStart(2, '0');
        const b = event.rgb.b.toString(16).padStart(2, '0');
        return `#${r}${g}${b}`;
      }
    }

    return fallbackColor;
  }
}

