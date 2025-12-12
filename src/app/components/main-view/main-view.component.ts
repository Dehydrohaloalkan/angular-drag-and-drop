import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { ColorPickerModule } from 'primeng/colorpicker';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { InputTextModule } from 'primeng/inputtext';
import { TooltipModule } from 'primeng/tooltip';
import { Subject, combineLatest, takeUntil } from 'rxjs';
import { CanvasService } from '../../services/canvas.service';
import { Card, CardService } from '../../services/card.service';
import { DragDropService } from '../../services/drag-drop.service';
import { CANVAS_CONSTANTS, CARD_CONSTANTS } from '../../utils/canvas.constants';
import { ColorUtil } from '../../utils/color.util';
import { TableLayoutUtil } from '../../utils/table-layout.util';

export type ViewMode = 'canvas' | 'table' | 'list';

@Component({
  selector: 'app-main-view',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ButtonModule,
    InputTextModule,
    CardModule,
    IconFieldModule,
    InputIconModule,
    ColorPickerModule,
    TooltipModule,
  ],
  templateUrl: './main-view.component.html',
  styleUrl: './main-view.component.scss',
})
export class MainViewComponent implements OnInit, OnDestroy, AfterViewInit {
  @ViewChild('canvasContainer', { static: false })
  canvasContainer!: ElementRef<HTMLDivElement>;
  @ViewChild('canvas', { static: false }) canvas!: ElementRef<HTMLDivElement>;

  cards: Card[] = [];
  viewMode: ViewMode = 'canvas';
  searchQuery: string = '';
  filteredCards: Card[] = [];
  highlightedCardId: string | null = null;
  isDimmed = false;
  colorPickerVisible: { [cardId: string]: boolean } = {};
  mouseCoordinates: { x: number; y: number } | null = null;
  isTableLayoutMode = false;

  private destroy$ = new Subject<void>();
  private panHandlers: { remove: () => void } | null = null;
  private panStart = { x: 0, y: 0 };
  private originalCardPositions: Map<string, { x: number; y: number }> =
    new Map();

  constructor(
    private cardService: CardService,
    private canvasService: CanvasService,
    private dragDropService: DragDropService,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    // Подписываемся на изменения карточек
    this.cardService.cards$
      .pipe(takeUntil(this.destroy$))
      .subscribe((cards) => {
        this.cards = cards;
        this.updateFilteredCards();
      });

    // Подписываемся на состояние canvas и drag-drop
    combineLatest([this.canvasService.state$, this.dragDropService.state$])
      .pipe(takeUntil(this.destroy$))
      .subscribe(([canvasState, dragState]) => {
        if (this.canvas) {
          this.canvasService.applyTransform(this.canvas.nativeElement);
        }
        this.cdr.detectChanges();
      });
  }

  ngAfterViewInit(): void {
    this.setupCanvas();
  }

  ngOnDestroy(): void {
    this.cleanupCanvas();
    this.destroy$.next();
    this.destroy$.complete();
  }

  private setupCanvas(): void {
    this.cleanupCanvas();

    if (!this.canvasContainer || this.viewMode !== 'canvas') {
      if (this.viewMode === 'canvas') {
        setTimeout(() => this.setupCanvas(), 100);
      }
      return;
    }

    const container = this.canvasContainer.nativeElement;
    this.initializeCanvasHandlers(container);
  }

  private initializeCanvasHandlers(container: HTMLElement): void {
    const handleMouseDown = (e: MouseEvent) => {
      if (this.viewMode !== 'canvas' || this.canvasService.state.isAnimating) {
        return;
      }

      const target = e.target as HTMLElement;
      const isOnCard = this.isClickOnCard(target);

      if (
        e.button === 0 &&
        !this.dragDropService.state.isDragging &&
        !isOnCard
      ) {
        this.canvasService.setPanning(true);
        const state = this.canvasService.state;
        this.panStart = {
          x: e.clientX - state.panOffset.x,
          y: e.clientY - state.panOffset.y,
        };
        container.style.cursor = 'grabbing';
        this.clearHighlight();
        e.preventDefault();
      }
    };

    const handleMouseMove = (e: MouseEvent) => {
      this.updateMouseCoordinates(e);

      const state = this.canvasService.state;
      if (state.isPanning && !this.dragDropService.state.isDragging) {
        const panOffset = {
          x: e.clientX - this.panStart.x,
          y: e.clientY - this.panStart.y,
        };
        this.canvasService.setPanOffset(panOffset.x, panOffset.y);
      }

      // Обновляем позицию при перетаскивании
      if (this.dragDropService.state.isDragging && this.canvas) {
        const canvasRect = this.canvas.nativeElement.getBoundingClientRect();
        const position = this.dragDropService.updateDrag(
          e.clientX,
          e.clientY,
          canvasRect,
          (value) => this.dragDropService.snapToGrid(value)
        );

        if (position) {
          this.cardService.updateCardPosition(
            this.dragDropService.state.draggedCard!.id,
            position.x,
            position.y
          );
        }
      }
    };

    const handleMouseUp = () => {
      if (this.canvasService.state.isPanning) {
        this.canvasService.setPanning(false);
        container.style.cursor = 'grab';
      }

      if (this.dragDropService.state.isDragging) {
        this.dragDropService.endDrag();
      }
    };

    const handleMouseLeave = () => {
      this.mouseCoordinates = null;
      this.cdr.detectChanges();
    };

    const handleWheel = (e: WheelEvent) => {
      if (this.viewMode !== 'canvas' || this.canvasService.state.isAnimating) {
        return;
      }

      e.preventDefault();

      const rect = container.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const state = this.canvasService.state;

      // Вычисляем координаты мыши в координатах canvas до изменения масштаба
      const canvasX = (mouseX - state.panOffset.x) / state.scale;
      const canvasY = (mouseY - state.panOffset.y) / state.scale;

      // Изменяем масштаб
      const delta =
        e.deltaY > 0
          ? -CANVAS_CONSTANTS.SCALE_STEP
          : CANVAS_CONSTANTS.SCALE_STEP;
      this.canvasService.adjustScale(delta);

      // Получаем новый масштаб и корректируем panOffset
      const newState = this.canvasService.state;
      const newPanX = mouseX - canvasX * newState.scale;
      const newPanY = mouseY - canvasY * newState.scale;
      this.canvasService.setPanOffset(newPanX, newPanY);
    };

    // Добавляем обработчики
    container.addEventListener('mousedown', handleMouseDown);
    container.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mousemove', handleMouseMove);
    container.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('mouseup', handleMouseUp);
    container.addEventListener('mouseleave', handleMouseLeave);
    container.addEventListener('wheel', handleWheel, { passive: false });

    const handleDocumentMouseMoveForCoords = (e: MouseEvent) => {
      if (this.viewMode === 'canvas') {
        this.updateMouseCoordinates(e);
      }
    };
    document.addEventListener('mousemove', handleDocumentMouseMoveForCoords);

    this.panHandlers = {
      remove: () => {
        container.removeEventListener('mousedown', handleMouseDown);
        container.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener(
          'mousemove',
          handleDocumentMouseMoveForCoords
        );
        container.removeEventListener('mouseup', handleMouseUp);
        document.removeEventListener('mouseup', handleMouseUp);
        container.removeEventListener('mouseleave', handleMouseLeave);
        container.removeEventListener('wheel', handleWheel);
      },
    };
  }

  private cleanupCanvas(): void {
    if (this.panHandlers) {
      this.panHandlers.remove();
      this.panHandlers = null;
    }
  }

  private updateMouseCoordinates(event: MouseEvent): void {
    if (!this.canvasContainer || !this.canvas) {
      this.mouseCoordinates = null;
      this.cdr.detectChanges();
      return;
    }

    const container = this.canvasContainer.nativeElement;
    const containerRect = container.getBoundingClientRect();

    const isInsideContainer =
      event.clientX >= containerRect.left &&
      event.clientX <= containerRect.right &&
      event.clientY >= containerRect.top &&
      event.clientY <= containerRect.bottom;

    if (!isInsideContainer) {
      this.mouseCoordinates = null;
      this.cdr.detectChanges();
      return;
    }

    const coords = this.canvasService.getCanvasCoordinates(
      event.clientX,
      event.clientY,
      containerRect
    );

    const snappedX = this.dragDropService.snapToGrid(coords.x);
    const snappedY = this.dragDropService.snapToGrid(coords.y);

    this.mouseCoordinates = { x: snappedX, y: snappedY };
    this.cdr.detectChanges();
  }

  private isClickOnCard(target: HTMLElement): boolean {
    return !!(
      target.closest('.card-item') ||
      target.closest('.table-card-item') ||
      target.closest('.p-card') ||
      target.closest('button') ||
      target.closest('.p-button')
    );
  }

  onCardMouseDown(event: MouseEvent, card: Card): void {
    if (
      this.viewMode !== 'canvas' ||
      this.canvasService.state.isAnimating ||
      this.isTableLayoutMode
    ) {
      return;
    }

    if (!this.dragDropService.canStartDrag(card, event.target as HTMLElement)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    this.canvasService.setPanning(false);

    if (this.canvas) {
      const canvasRect = this.canvas.nativeElement.getBoundingClientRect();
      this.dragDropService.startDrag(
        card,
        event.clientX,
        event.clientY,
        canvasRect
      );
    }
  }

  setViewMode(mode: ViewMode): void {
    const previousMode = this.viewMode;
    this.viewMode = mode;

    if (mode === 'list') {
      this.resetCanvasState();
      this.isTableLayoutMode = false;
    } else if (mode === 'table') {
      if (this.viewMode !== 'canvas') {
        this.viewMode = 'canvas';
      }
      if (!this.isTableLayoutMode) {
        this.arrangeCardsInTable();
      }
    } else if (mode === 'canvas') {
      if (this.isTableLayoutMode) {
        this.restoreOriginalCardPositions();
      }

      if (previousMode !== 'canvas') {
        this.initializeCanvasPosition();
      }
      setTimeout(() => {
        this.setupCanvas();
      }, 0);
    }

    if (mode !== 'canvas') {
      this.mouseCoordinates = null;
    }
  }

  private resetCanvasState(): void {
    this.canvasService.reset();
    this.mouseCoordinates = null;
  }

  private initializeCanvasPosition(): void {
    const container = this.canvasContainer?.nativeElement;
    if (container) {
      const containerRect = container.getBoundingClientRect();
      this.canvasService.setPanOffset(
        containerRect.width / 2,
        containerRect.height / 2
      );
    } else {
      this.canvasService.setPanOffset(0, 0);
    }
    this.canvasService.setScale(CANVAS_CONSTANTS.DEFAULT_SCALE);
  }

  private arrangeCardsInTable(): void {
    this.cards.forEach((card) => {
      this.originalCardPositions.set(card.id, { x: card.x, y: card.y });
    });
    this.isTableLayoutMode = true;
    this.cdr.detectChanges();
  }

  private restoreOriginalCardPositions(): void {
    this.isTableLayoutMode = false;
    this.originalCardPositions.clear();
    this.cdr.detectChanges();
  }

  updateFilteredCards(): void {
    if (!this.searchQuery.trim()) {
      this.filteredCards = this.cards;
    } else {
      const query = this.searchQuery.toLowerCase().trim();
      this.filteredCards = this.cards.filter((card) =>
        card.title.toLowerCase().includes(query)
      );
    }
  }

  onSearchInput(): void {
    this.updateFilteredCards();

    if (!this.searchQuery.trim()) {
      this.clearHighlight();
      return;
    }

    if (this.viewMode === 'canvas') {
      this.onSearch();
    }
  }

  onSearch(): void {
    if (!this.searchQuery.trim()) {
      this.clearHighlight();
      return;
    }

    const card = this.cardService.findCardByTitle(this.searchQuery);
    if (card && this.viewMode === 'canvas') {
      this.highlightCard(card);
      this.centerOnCard(card);
    } else if (card && this.isTableLayoutMode) {
      // В режиме таблицы также подсвечиваем и центрируем карточку
      this.highlightCard(card);
      this.centerOnCard(card);
    } else {
      this.clearHighlight();
    }
  }

  private highlightCard(card: Card): void {
    this.highlightedCardId = card.id;
    this.isDimmed = true;
    this.cdr.detectChanges();
  }

  private clearHighlight(): void {
    this.highlightedCardId = null;
    this.isDimmed = false;
    this.cdr.detectChanges();
  }

  private centerOnCard(card: Card): void {
    const container = this.canvasContainer?.nativeElement;
    if (container && this.canvas) {
      // Используем offsetWidth/offsetHeight для более точного вычисления размеров
      const containerWidth = container.offsetWidth;
      const containerHeight = container.offsetHeight;

      // Получаем актуальную позицию карточки (с учетом режима таблицы)
      let cardX = card.x;
      let cardY = card.y;

      if (this.isTableLayoutMode) {
        const cardIndex = this.cards.findIndex((c) => c.id === card.id);
        if (cardIndex !== -1) {
          const tablePosition = TableLayoutUtil.getTableCardPosition(
            cardIndex,
            this.cards.length
          );
          cardX = tablePosition.x;
          cardY = tablePosition.y;
        }
      }

      // Учитываем размер карточки для центрирования (центр карточки, а не левый верхний угол)
      const cardCenterX = cardX + CARD_CONSTANTS.WIDTH / 2;
      const cardCenterY = cardY + CARD_CONSTANTS.HEIGHT / 2;

      this.canvasService.animateToPosition(
        cardCenterX,
        cardCenterY,
        containerWidth,
        containerHeight,
        (x, y) => {
          this.canvasService.setPanOffset(x, y);
          if (this.canvas) {
            this.canvasService.applyTransform(this.canvas.nativeElement);
          }
        }
      );
    }
  }

  navigateToCard(card: Card): void {
    if (card.route) {
      this.router.navigate([card.route]);
    } else {
      this.router.navigate(['/card', card.id]);
    }
  }

  getCardStyle(card: Card): any {
    if (this.viewMode !== 'canvas') {
      return {};
    }

    const isHighlighted = this.highlightedCardId === card.id;
    const isDimmed = this.isDimmed && !isHighlighted;
    const dragState = this.dragDropService.state;

    // Если карточка перетаскивается, используем визуальную позицию
    if (dragState.dragPreview && dragState.dragPreview.cardId === card.id) {
      return {
        position: 'absolute',
        left: `${dragState.dragPreview.x}px`,
        top: `${dragState.dragPreview.y}px`,
        cursor: card.locked ? 'not-allowed' : 'move',
        opacity: 0.8,
        zIndex: 1000,
        transition: 'none',
      };
    }

    // Вычисляем позицию карточки
    let cardX = card.x;
    let cardY = card.y;

    if (this.isTableLayoutMode) {
      // В режиме таблицы используем все карточки для позиционирования,
      // чтобы позиции не менялись при фильтрации
      const cardIndex = this.cards.findIndex((c) => c.id === card.id);
      if (cardIndex !== -1) {
        const tablePosition = TableLayoutUtil.getTableCardPosition(
          cardIndex,
          this.cards.length
        );
        cardX = tablePosition.x;
        cardY = tablePosition.y;
      }
    }

    // В режиме таблицы скрываем карточки, которые не соответствуют поисковому запросу
    const isFilteredOut =
      this.isTableLayoutMode &&
      this.searchQuery.trim() &&
      !this.filteredCards.some((c) => c.id === card.id);

    return {
      position: 'absolute',
      left: `${cardX}px`,
      top: `${cardY}px`,
      cursor: this.isTableLayoutMode || card.locked ? 'default' : 'move',
      opacity: isFilteredOut ? 0 : isDimmed ? 0.3 : 1,
      pointerEvents: isFilteredOut ? 'none' : 'auto',
      transition: dragState.isDragging
        ? 'none'
        : 'left 0.5s cubic-bezier(0.4, 0, 0.2, 1), top 0.5s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s',
      zIndex: isHighlighted ? 100 : 10,
    };
  }

  getTableCardStyle(card: Card, index: number, totalCards: number): any {
    const position = TableLayoutUtil.getTableCardPosition(index, totalCards);
    return {
      position: 'absolute',
      left: `${position.x}px`,
      top: `${position.y}px`,
      cursor: 'default',
      pointerEvents: 'auto',
      zIndex: 10,
    };
  }

  getCardBackgroundColor(card: Card): string {
    return card.color || '#ffffff';
  }

  getCardClass(card: Card): string {
    if (this.viewMode === 'canvas' && this.highlightedCardId === card.id) {
      return 'card-item highlighted';
    }
    return 'card-item';
  }

  getCardsForView(): Card[] {
    if (this.viewMode === 'list' || this.viewMode === 'table') {
      return this.filteredCards;
    }
    return this.cards;
  }

  toggleCardLock(card: Card, event: Event): void {
    event.stopPropagation();
    const updatedCard = { ...card, locked: !card.locked };
    this.cardService.updateCard(updatedCard);
  }

  onColorChange(card: Card, event: any): void {
    if (event?.originalEvent) {
      event.originalEvent.stopPropagation();
    }

    const color = ColorUtil.extractColorFromEvent(
      event,
      card.color || '#ffffff'
    );
    const updatedCard = { ...card, color };
    this.cardService.updateCard(updatedCard);
    this.updateFilteredCards();
    this.cdr.detectChanges();
  }

  getCardTextColor(card: Card): string {
    const bgColor = this.getCardBackgroundColor(card);
    return ColorUtil.getContrastTextColor(bgColor);
  }

  toggleColorPicker(card: Card, event: Event): void {
    event.stopPropagation();
    const isVisible = this.colorPickerVisible[card.id];

    // Закрываем все остальные colorpicker
    Object.keys(this.colorPickerVisible).forEach((key) => {
      this.colorPickerVisible[key] = false;
    });

    // Открываем/закрываем текущий
    this.colorPickerVisible[card.id] = !isVisible;
    this.cdr.detectChanges();

    // Закрываем при клике вне colorpicker
    if (this.colorPickerVisible[card.id]) {
      setTimeout(() => {
        const clickHandler = (e: MouseEvent) => {
          const target = e.target as HTMLElement;
          if (
            !target.closest('.color-picker-popup') &&
            !target.closest(`[data-card-id="${card.id}"]`)
          ) {
            this.colorPickerVisible[card.id] = false;
            this.cdr.detectChanges();
            document.removeEventListener('click', clickHandler);
          }
        };
        setTimeout(() => document.addEventListener('click', clickHandler), 0);
      }, 0);
    }
  }

  isColorPickerVisible(card: Card): boolean {
    return !!this.colorPickerVisible[card.id];
  }
}
