import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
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
  sortedCards: Card[] = []; // Отсортированные карточки для режима таблицы
  viewMode: ViewMode = 'canvas';
  searchQuery: string = '';
  filteredCards: Card[] = [];
  highlightedCardId: string | null = null;
  isDimmed = false;
  colorPickerVisible: { [cardId: string]: boolean } = {};
  mouseCoordinates: { x: number; y: number } | null = null;
  isTableLayoutMode = false;

  // Сортировка
  sortOrder: 'asc' | 'desc' | null = null;
  isSorting = false;

  // Навигация стрелками
  selectedCardId: string | null = null;

  private destroy$ = new Subject<void>();
  private panHandlers: { remove: () => void } | null = null;
  private panStart = { x: 0, y: 0 };
  private originalCardPositions: Map<string, { x: number; y: number }> =
    new Map();
  private isCanvasInitialized = false;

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
        // Если есть активная сортировка, применяем её к новым карточкам
        if (this.sortOrder && this.isTableLayoutMode) {
          this.applySortingToCards();
        } else {
          this.sortedCards = [];
        }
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
    // Даем время для полной инициализации перед setup
    setTimeout(() => {
      this.setupCanvas();
    }, 0);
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
      const state = this.canvasService.state;

      // Обновляем координаты мыши только если не происходит панорамирование
      // чтобы избежать конфликтов при вычислении координат
      if (!state.isPanning && !this.dragDropService.state.isDragging) {
        requestAnimationFrame(() => {
          this.updateMouseCoordinates(e);
        });
      }

      // Обновляем panOffset только при активном панорамировании
      if (state.isPanning && !this.dragDropService.state.isDragging) {
        const panOffset = {
          x: e.clientX - this.panStart.x,
          y: e.clientY - this.panStart.y,
        };
        this.canvasService.setPanOffset(panOffset.x, panOffset.y);
        // Применяем transform сразу после обновления
        if (this.canvas) {
          this.canvasService.applyTransform(this.canvas.nativeElement);
        }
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
      if (this.viewMode === 'canvas' && this.canvasContainer && this.canvas) {
        // Используем requestAnimationFrame для плавного обновления
        requestAnimationFrame(() => {
          this.updateMouseCoordinates(e);
        });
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

    // Не обновляем координаты во время панорамирования или перетаскивания
    const canvasState = this.canvasService.state;
    if (canvasState.isPanning || this.dragDropService.state.isDragging) {
      return;
    }

    const container = this.canvasContainer.nativeElement;
    const containerRect = container.getBoundingClientRect();

    // Проверяем, что контейнер имеет размеры
    if (containerRect.width === 0 || containerRect.height === 0) {
      return;
    }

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

    // Используем актуальное состояние canvas для вычисления координат
    const coords = this.canvasService.getCanvasCoordinates(
      event.clientX,
      event.clientY,
      containerRect
    );

    const snappedX = this.dragDropService.snapToGrid(coords.x);
    const snappedY = this.dragDropService.snapToGrid(coords.y);

    // Обновляем координаты только если они изменились, чтобы избежать лишних обновлений
    if (
      !this.mouseCoordinates ||
      this.mouseCoordinates.x !== snappedX ||
      this.mouseCoordinates.y !== snappedY
    ) {
      this.mouseCoordinates = { x: snappedX, y: snappedY };
      this.cdr.detectChanges();
    }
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
    const wasTableMode = this.isTableLayoutMode;

    // Сбрасываем выделение при переключении режимов
    this.selectedCardId = null;
    this.highlightedCardId = null;
    this.isDimmed = false;

    if (mode === 'list') {
      // Восстанавливаем позиции перед переключением на список
      if (wasTableMode) {
        this.restoreOriginalCardPositions();
      }
      this.resetCanvasState();
      this.isTableLayoutMode = false;
      this.sortOrder = null;
      this.sortedCards = [];
      this.viewMode = mode;
    } else if (mode === 'table') {
      this.viewMode = 'canvas';
      if (!this.isTableLayoutMode) {
        this.arrangeCardsInTable();
      }
    } else if (mode === 'canvas') {
      // Восстанавливаем позиции при выходе из режима таблицы
      if (wasTableMode) {
        this.restoreOriginalCardPositions();
      }
      this.viewMode = mode;

      // Сбрасываем координаты мыши при переключении на canvas
      this.mouseCoordinates = null;

      if (previousMode !== 'canvas') {
        // Сбрасываем флаг инициализации
        this.isCanvasInitialized = false;

        // Сбрасываем состояние панорамирования
        this.canvasService.setPanning(false);
        this.panStart = { x: 0, y: 0 };

        // Даем время для рендеринга перед инициализацией
        setTimeout(() => {
          this.initializeCanvasPosition();
          // Даем еще немного времени после инициализации перед setup
          setTimeout(() => {
            this.setupCanvas();
          }, 10);
        }, 50);
      } else {
        setTimeout(() => {
          this.setupCanvas();
        }, 0);
      }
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
    // Ждем, пока контейнер будет готов
    setTimeout(() => {
      const container = this.canvasContainer?.nativeElement;
      if (container) {
        // Используем offsetWidth/offsetHeight для более точного вычисления размеров
        const containerWidth = container.offsetWidth || container.clientWidth;
        const containerHeight =
          container.offsetHeight || container.clientHeight;

        if (containerWidth > 0 && containerHeight > 0) {
          const centerX = containerWidth / 2;
          const centerY = containerHeight / 2;

          // Убеждаемся, что isPanning сброшен
          this.canvasService.setPanning(false);

          // Сбрасываем panStart
          this.panStart = { x: 0, y: 0 };

          // Устанавливаем panOffset в центр
          this.canvasService.setPanOffset(centerX, centerY);

          // Применяем transform сразу
          if (this.canvas) {
            this.canvasService.applyTransform(this.canvas.nativeElement);
          }

          // Помечаем canvas как инициализированный сразу после установки panOffset
          this.isCanvasInitialized = true;

          // Координаты мыши обновятся автоматически при следующем движении мыши
        } else {
          // Если размеры еще не готовы, пробуем еще раз
          requestAnimationFrame(() => {
            this.initializeCanvasPosition();
          });
        }
      } else {
        this.canvasService.setPanOffset(0, 0);
        this.isCanvasInitialized = true;
      }
      this.canvasService.setScale(CANVAS_CONSTANTS.DEFAULT_SCALE);
    }, 0);
  }

  private arrangeCardsInTable(): void {
    this.cards.forEach((card) => {
      this.originalCardPositions.set(card.id, { x: card.x, y: card.y });
    });
    this.isTableLayoutMode = true;
    // Если есть активная сортировка, применяем её
    if (this.sortOrder) {
      this.applySortingToCards();
    } else {
      this.sortedCards = [];
    }
    this.cdr.detectChanges();
  }

  private restoreOriginalCardPositions(): void {
    this.isTableLayoutMode = false;

    // Сбрасываем флаг сортировки
    this.isSorting = false;
    this.sortedCards = [];

    // Восстанавливаем оригинальные позиции карточек
    if (this.originalCardPositions.size > 0) {
      this.originalCardPositions.forEach((position, cardId) => {
        this.cardService.updateCardPosition(cardId, position.x, position.y);
      });
      this.originalCardPositions.clear();
    }

    // Сбрасываем сортировку
    this.sortOrder = null;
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

  sortCardsAscending(): void {
    this.sortOrder = 'asc';
    this.applySortingToCards();
  }

  sortCardsDescending(): void {
    this.sortOrder = 'desc';
    this.applySortingToCards();
  }

  private applySortingToCards(): void {
    // Сортировка работает только в режиме таблицы
    if (!this.sortOrder || !this.isTableLayoutMode) {
      this.sortedCards = [];
      return;
    }

    // Включаем флаг сортировки для анимации
    this.isSorting = true;

    // Создаем отсортированную копию всех карточек
    const cardsToSort = [...this.cards];
    cardsToSort.sort((a, b) => {
      const comparison = a.title.localeCompare(b.title, 'ru', {
        sensitivity: 'base',
      });
      return this.sortOrder === 'asc' ? comparison : -comparison;
    });

    // Обновляем отсортированный массив
    this.sortedCards = cardsToSort;
    this.cdr.detectChanges();

    // Выключаем флаг сортировки после завершения анимации
    const animationDuration = 600; // Длительность анимации в мс
    const maxDelay = cardsToSort.length * 20; // Максимальная задержка для последней карточки
    setTimeout(() => {
      this.isSorting = false;
      this.cdr.detectChanges();
    }, animationDuration + maxDelay);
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
      // В режиме таблицы используем отсортированные карточки, если есть сортировка
      const cardsForPositioning =
        this.sortedCards.length > 0 ? this.sortedCards : this.cards;
      const cardIndex = cardsForPositioning.findIndex((c) => c.id === card.id);
      if (cardIndex !== -1) {
        const tablePosition = TableLayoutUtil.getTableCardPosition(
          cardIndex,
          cardsForPositioning.length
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

    // Вычисляем задержку для каскадной анимации при сортировке
    let transitionDelay = '0s';
    if (
      this.isSorting &&
      this.isTableLayoutMode &&
      this.sortedCards.length > 0
    ) {
      const sortedIndex = this.sortedCards.findIndex((c) => c.id === card.id);
      if (sortedIndex !== -1) {
        // Каждая карточка анимируется с небольшой задержкой для каскадного эффекта
        transitionDelay = `${(sortedIndex * 20) / 1000}s`; // 20ms задержка между карточками
      }
    }

    return {
      position: 'absolute',
      left: `${cardX}px`,
      top: `${cardY}px`,
      cursor: this.isTableLayoutMode || card.locked ? 'default' : 'move',
      opacity: isFilteredOut ? 0 : isDimmed ? 0.3 : 1,
      pointerEvents: isFilteredOut ? 'none' : 'auto',
      transition: dragState.isDragging ? 'none' : undefined,
      transitionDelay: dragState.isDragging
        ? '0s'
        : transitionDelay !== '0s'
        ? transitionDelay
        : undefined,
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
    const classes = ['card-item'];
    if (
      this.viewMode === 'canvas' &&
      (this.highlightedCardId === card.id || this.selectedCardId === card.id)
    ) {
      classes.push('highlighted');
    }
    if (this.selectedCardId === card.id) {
      classes.push('selected');
    }
    return classes.join(' ');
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

  // Навигация стрелками
  @HostListener('window:keydown', ['$event'])
  handleKeyDown(event: KeyboardEvent): void {
    // Игнорируем, если фокус на input или других элементах ввода
    const target = event.target as HTMLElement;
    if (
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.isContentEditable
    ) {
      return;
    }

    // Обрабатываем Enter для навигации к выделенной карточке
    if (event.key === 'Enter') {
      if (this.selectedCardId) {
        const selectedCard = this.cards.find(
          (c) => c.id === this.selectedCardId
        );
        if (selectedCard) {
          event.preventDefault();
          this.navigateToCard(selectedCard);
        }
      }
      return;
    }

    // Обрабатываем стрелки
    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)
    ) {
      event.preventDefault();
      this.navigateWithArrows(event.key);
    }
  }

  private navigateWithArrows(key: string): void {
    const cardsToNavigate = this.getCardsForNavigation();
    if (cardsToNavigate.length === 0) {
      return;
    }

    // Если нет выделенной карточки, выбираем ближайшую к центру
    if (!this.selectedCardId) {
      const centerCard = this.findNearestCardToCenter(cardsToNavigate);
      if (centerCard) {
        this.selectCard(centerCard);
      } else {
        this.selectCard(cardsToNavigate[0]);
      }
      return;
    }

    const currentCard = cardsToNavigate.find(
      (c) => c.id === this.selectedCardId
    );

    if (!currentCard) {
      this.selectCard(cardsToNavigate[0]);
      return;
    }

    // В режиме таблицы используем индексы, в обычном режиме - позиции
    if (this.isTableLayoutMode) {
      this.navigateInTableMode(key, cardsToNavigate, currentCard);
    } else {
      this.navigateInCanvasMode(key, cardsToNavigate, currentCard);
    }
  }

  private navigateInTableMode(
    key: string,
    cardsToNavigate: Card[],
    currentCard: Card
  ): void {
    const currentIndex = cardsToNavigate.findIndex(
      (c) => c.id === currentCard.id
    );

    if (currentIndex === -1) {
      this.selectCard(cardsToNavigate[0]);
      return;
    }

    let newIndex = currentIndex;
    const cols = Math.ceil(Math.sqrt(cardsToNavigate.length * 1.5));

    switch (key) {
      case 'ArrowUp':
        newIndex = Math.max(0, currentIndex - cols);
        break;
      case 'ArrowDown':
        newIndex = Math.min(cardsToNavigate.length - 1, currentIndex + cols);
        break;
      case 'ArrowLeft':
        newIndex = Math.max(0, currentIndex - 1);
        break;
      case 'ArrowRight':
        newIndex = Math.min(cardsToNavigate.length - 1, currentIndex + 1);
        break;
    }

    if (
      newIndex !== currentIndex &&
      newIndex >= 0 &&
      newIndex < cardsToNavigate.length
    ) {
      this.selectCard(cardsToNavigate[newIndex]);
    }
  }

  private navigateInCanvasMode(
    key: string,
    cardsToNavigate: Card[],
    currentCard: Card
  ): void {
    // Находим ближайшую карточку в направлении стрелки на основе позиций
    const currentX = currentCard.x + CARD_CONSTANTS.WIDTH / 2;
    const currentY = currentCard.y + CARD_CONSTANTS.HEIGHT / 2;

    let nearestCard: Card | null = null;
    let minDistance = Infinity;

    cardsToNavigate.forEach((card) => {
      if (card.id === currentCard.id) {
        return;
      }

      const cardX = card.x + CARD_CONSTANTS.WIDTH / 2;
      const cardY = card.y + CARD_CONSTANTS.HEIGHT / 2;

      let isInDirection = false;
      let distance = 0;

      switch (key) {
        case 'ArrowUp':
          // Ищем карточку выше (меньше Y)
          if (cardY < currentY) {
            isInDirection = true;
            const dx = Math.abs(cardX - currentX);
            const dy = currentY - cardY;
            distance = Math.sqrt(dx * dx + dy * dy);
          }
          break;
        case 'ArrowDown':
          // Ищем карточку ниже (больше Y)
          if (cardY > currentY) {
            isInDirection = true;
            const dx = Math.abs(cardX - currentX);
            const dy = cardY - currentY;
            distance = Math.sqrt(dx * dx + dy * dy);
          }
          break;
        case 'ArrowLeft':
          // Ищем карточку слева (меньше X)
          if (cardX < currentX) {
            isInDirection = true;
            const dx = currentX - cardX;
            const dy = Math.abs(cardY - currentY);
            distance = Math.sqrt(dx * dx + dy * dy);
          }
          break;
        case 'ArrowRight':
          // Ищем карточку справа (больше X)
          if (cardX > currentX) {
            isInDirection = true;
            const dx = cardX - currentX;
            const dy = Math.abs(cardY - currentY);
            distance = Math.sqrt(dx * dx + dy * dy);
          }
          break;
      }

      if (isInDirection && distance < minDistance) {
        minDistance = distance;
        nearestCard = card;
      }
    });

    if (nearestCard) {
      this.selectCard(nearestCard);
    }
  }

  private findNearestCardToCenter(cards: Card[]): Card | null {
    if (cards.length === 0) {
      return null;
    }

    // Центр экрана в координатах canvas (примерно 0,0 после инициализации)
    const centerX = 0;
    const centerY = 0;

    let nearestCard: Card | null = null;
    let minDistance = Infinity;

    cards.forEach((card) => {
      const cardX = card.x + CARD_CONSTANTS.WIDTH / 2;
      const cardY = card.y + CARD_CONSTANTS.HEIGHT / 2;
      const distance = Math.sqrt(
        Math.pow(cardX - centerX, 2) + Math.pow(cardY - centerY, 2)
      );

      if (distance < minDistance) {
        minDistance = distance;
        nearestCard = card;
      }
    });

    return nearestCard;
  }

  private getCardsForNavigation(): Card[] {
    // В режиме таблицы используем все карточки (с учетом сортировки)
    if (this.isTableLayoutMode) {
      return this.cards;
    }
    // В обычном режиме используем отфильтрованные карточки
    return this.filteredCards.length > 0 ? this.filteredCards : this.cards;
  }

  private selectCard(card: Card): void {
    this.selectedCardId = card.id;
    this.highlightedCardId = card.id;
    this.isDimmed = true;
    this.centerOnCard(card);
    this.cdr.detectChanges();
  }
}
