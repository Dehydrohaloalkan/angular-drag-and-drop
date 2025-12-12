import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { CANVAS_CONSTANTS } from '../utils/canvas.constants';

export interface CanvasState {
  panOffset: { x: number; y: number };
  scale: number;
  isPanning: boolean;
  isAnimating: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class CanvasService {
  private stateSubject = new BehaviorSubject<CanvasState>({
    panOffset: { x: 0, y: 0 },
    scale: CANVAS_CONSTANTS.DEFAULT_SCALE,
    isPanning: false,
    isAnimating: false,
  });

  public state$: Observable<CanvasState> = this.stateSubject.asObservable();

  get state(): CanvasState {
    return this.stateSubject.value;
  }

  /**
   * Обновляет позицию панорамирования
   */
  setPanOffset(x: number, y: number): void {
    this.updateState({ panOffset: { x, y } });
  }

  /**
   * Обновляет масштаб
   */
  setScale(scale: number): void {
    const clampedScale = Math.max(
      CANVAS_CONSTANTS.MIN_SCALE,
      Math.min(CANVAS_CONSTANTS.MAX_SCALE, scale)
    );
    this.updateState({ scale: clampedScale });
  }

  /**
   * Увеличивает или уменьшает масштаб
   */
  adjustScale(delta: number): void {
    const newScale = Math.max(
      CANVAS_CONSTANTS.MIN_SCALE,
      Math.min(
        CANVAS_CONSTANTS.MAX_SCALE,
        this.state.scale + delta
      )
    );
    if (newScale !== this.state.scale) {
      this.setScale(newScale);
    }
  }

  /**
   * Обновляет состояние панорамирования
   */
  setPanning(isPanning: boolean): void {
    this.updateState({ isPanning });
  }

  /**
   * Обновляет состояние анимации
   */
  setAnimating(isAnimating: boolean): void {
    this.updateState({ isAnimating });
  }

  /**
   * Сбрасывает canvas к начальному состоянию
   */
  reset(): void {
    this.stateSubject.next({
      panOffset: { x: 0, y: 0 },
      scale: CANVAS_CONSTANTS.DEFAULT_SCALE,
      isPanning: false,
      isAnimating: false,
    });
  }

  /**
   * Центрирует canvas на указанной позиции
   */
  centerOnPosition(
    x: number,
    y: number,
    containerWidth: number,
    containerHeight: number
  ): void {
    const centerX = containerWidth / 2;
    const centerY = containerHeight / 2;
    const targetX = centerX - x * this.state.scale;
    const targetY = centerY - y * this.state.scale;
    this.setPanOffset(targetX, targetY);
  }

  /**
   * Анимирует перемещение к указанной позиции
   * x, y - координаты точки в координатах canvas, которую нужно центрировать
   */
  animateToPosition(
    x: number,
    y: number,
    containerWidth: number,
    containerHeight: number,
    onUpdate: (x: number, y: number) => void,
    onComplete?: () => void
  ): void {
    // Центр контейнера
    const centerX = containerWidth / 2;
    const centerY = containerHeight / 2;
    
    // Чтобы точка (x, y) в координатах canvas оказалась в центре экрана:
    // centerX = x * scale + panOffset.x  =>  panOffset.x = centerX - x * scale
    // centerY = y * scale + panOffset.y  =>  panOffset.y = centerY - y * scale
    const targetX = centerX - x * this.state.scale;
    const targetY = centerY - y * this.state.scale;

    const startX = this.state.panOffset.x;
    const startY = this.state.panOffset.y;
    const duration = CANVAS_CONSTANTS.ANIMATION_DURATION;
    const startTime = Date.now();

    this.setAnimating(true);

    const animate = () => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const ease = 1 - Math.pow(1 - progress, 3); // easing функция

      const currentX = startX + (targetX - startX) * ease;
      const currentY = startY + (targetY - startY) * ease;

      this.setPanOffset(currentX, currentY);
      onUpdate(currentX, currentY);

      if (progress < 1) {
        requestAnimationFrame(animate);
      } else {
        this.setAnimating(false);
        onComplete?.();
      }
    };

    animate();
  }

  /**
   * Вычисляет координаты мыши в координатах canvas
   */
  getCanvasCoordinates(
    mouseX: number,
    mouseY: number,
    containerRect: DOMRect
  ): { x: number; y: number } {
    const mouseXInContainer = mouseX - containerRect.left;
    const mouseYInContainer = mouseY - containerRect.top;
    const canvasX = (mouseXInContainer - this.state.panOffset.x) / this.state.scale;
    const canvasY = (mouseYInContainer - this.state.panOffset.y) / this.state.scale;
    return { x: canvasX, y: canvasY };
  }

  /**
   * Применяет transform к элементу canvas
   */
  applyTransform(element: HTMLElement): void {
    const { panOffset, scale } = this.state;
    element.style.transform = `translate(${panOffset.x}px, ${panOffset.y}px) scale(${scale})`;
    element.style.transformOrigin = '0 0';
  }

  private updateState(partial: Partial<CanvasState>): void {
    this.stateSubject.next({ ...this.state, ...partial });
  }
}

