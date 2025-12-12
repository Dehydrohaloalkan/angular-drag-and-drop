import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { Card } from './card.service';
import { CANVAS_CONSTANTS } from '../utils/canvas.constants';
import { CanvasService } from './canvas.service';

export interface DragState {
  isDragging: boolean;
  draggedCard: Card | null;
  dragOffset: { x: number; y: number };
  dragPreview: { cardId: string; x: number; y: number } | null;
}

@Injectable({
  providedIn: 'root',
})
export class DragDropService {
  private stateSubject = new BehaviorSubject<DragState>({
    isDragging: false,
    draggedCard: null,
    dragOffset: { x: 0, y: 0 },
    dragPreview: null,
  });

  public state$: Observable<DragState> = this.stateSubject.asObservable();

  get state(): DragState {
    return this.stateSubject.value;
  }

  constructor(private canvasService: CanvasService) {}

  /**
   * Начинает перетаскивание карточки
   */
  startDrag(
    card: Card,
    mouseX: number,
    mouseY: number,
    canvasRect: DOMRect
  ): void {
    const canvasCoords = this.canvasService.getCanvasCoordinates(
      mouseX,
      mouseY,
      canvasRect
    );

    const dragOffset = {
      x: canvasCoords.x - card.x,
      y: canvasCoords.y - card.y,
    };

    this.stateSubject.next({
      isDragging: true,
      draggedCard: card,
      dragOffset,
      dragPreview: null,
    });
  }

  /**
   * Обновляет позицию при перетаскивании
   */
  updateDrag(
    mouseX: number,
    mouseY: number,
    canvasRect: DOMRect,
    snapToGrid: (value: number) => number
  ): { x: number; y: number } | null {
    if (!this.state.isDragging || !this.state.draggedCard) {
      return null;
    }

    const canvasCoords = this.canvasService.getCanvasCoordinates(
      mouseX,
      mouseY,
      canvasRect
    );

    const newX = snapToGrid(canvasCoords.x - this.state.dragOffset.x);
    const newY = snapToGrid(canvasCoords.y - this.state.dragOffset.y);

    this.stateSubject.next({
      ...this.state,
      dragPreview: {
        cardId: this.state.draggedCard.id,
        x: newX,
        y: newY,
      },
    });

    return { x: newX, y: newY };
  }

  /**
   * Завершает перетаскивание
   */
  endDrag(): void {
    this.stateSubject.next({
      isDragging: false,
      draggedCard: null,
      dragOffset: { x: 0, y: 0 },
      dragPreview: null,
    });
  }

  /**
   * Проверяет, можно ли начать перетаскивание
   */
  canStartDrag(card: Card, target: HTMLElement): boolean {
    if (card.locked) return false;

    // Проверяем, что клик не на кнопке
    return !(
      target.closest('button') ||
      target.closest('.p-button') ||
      target.closest('.card-controls')
    );
  }

  /**
   * Привязка к сетке
   */
  snapToGrid(value: number): number {
    return Math.round(value / CANVAS_CONSTANTS.GRID_SIZE) * CANVAS_CONSTANTS.GRID_SIZE;
  }
}

