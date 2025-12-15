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

export type ViewMode =
  | 'canvas'
  | 'table'
  | 'list'
  | 'bubbles'
  | 'cubes'
  | 'slot';

// Интерфейс для пузыря
interface Bubble {
  cardId: string;
  x: number;
  y: number;
  vx: number; // скорость по X
  vy: number; // скорость по Y
  radius: number; // радиус пузыря
  color: string;
  deformationX: number; // деформация по X (0-1)
  deformationY: number; // деформация по Y (0-1)
  deformationAngle: number; // угол деформации в радианах
}

// Интерфейс для кубика
interface Cube {
  id: number;
  cards: Card[]; // максимум 6 карточек (по одной на грань)
  rotationX: number; // угол вращения по X в градусах
  rotationY: number; // угол вращения по Y в градусах
  targetFace: number | null; // целевая грань для показа (0-5)
}

// Константы для оптимизации
const ANIMATION_DELAY_PER_CARD = 20;
const SORT_ANIMATION_DURATION = 600;
const CANVAS_INIT_DELAY = 50;
const CANVAS_SETUP_DELAY = 10;

// Константы для пузырей
const BUBBLE_MIN_RADIUS = 40;
const BUBBLE_MAX_RADIUS = 80;
const BUBBLE_MIN_SPEED = 0.5;
const BUBBLE_MAX_SPEED = 2;
const BUBBLE_COLLISION_DAMPING = 0.9;
const BUBBLE_DEFORMATION_AMOUNT = 0.3; // Максимальная деформация (30%)
const BUBBLE_DEFORMATION_DECAY = 0.95; // Скорость восстановления формы (0.95 = быстрое восстановление)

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
  @ViewChild('searchInput', { static: false })
  searchInput!: ElementRef<HTMLInputElement>;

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

  // Режим пузырей
  private bubbles: Map<string, Bubble> = new Map();
  private animationFrameId: number | null = null;
  private containerWidth = 0;
  private containerHeight = 0;

  // Режим кубиков
  cubes: Cube[] = [];
  currentCubeIndex = 0;
  isCubeRotating = false;
  cubeRotationX: { [cubeIndex: number]: number } = {};
  cubeRotationY: { [cubeIndex: number]: number } = {};
  cubeSearchAnimation: { [cubeIndex: number]: boolean } = {};
  private cubeSearchTimeout: ReturnType<typeof setTimeout> | null = null;
  private cubeRotationInterval: ReturnType<typeof setInterval> | null = null;

  // Режим слот-машины
  slotMachineReels: Card[][] = [[], [], []]; // 3 карусели
  reelPositions: number[] = [0, 0, 0]; // Позиции каруселей (в карточках)
  isReelSpinning: boolean[] = [false, false, false]; // Состояние вращения каждой карусели
  leverPosition: number = 0; // Позиция рычага (0 = вверху, 1 = внизу)
  isLeverPulling: boolean = false; // Тянется ли рычаг
  private reelSpinIntervals: ReturnType<typeof setInterval>[] = [];

  private destroy$ = new Subject<void>();
  private panHandlers: { remove: () => void } | null = null;
  private panStart = { x: 0, y: 0 };
  private originalCardPositions: Map<string, { x: number; y: number }> =
    new Map();
  private isCanvasInitialized = false;
  private ctrlFHandler: ((event: KeyboardEvent) => void) | null = null;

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

        // Если режим пузырей активен, обновляем пузыри
        if (this.viewMode === 'bubbles') {
          requestAnimationFrame(() => {
            this.initializeBubbles();
          });
        }
        // Если режим кубиков активен, обновляем кубики
        if (this.viewMode === 'cubes') {
          requestAnimationFrame(() => {
            this.initializeCubes();
          });
        }
      });

    // Подписываемся на состояние canvas и drag-drop
    combineLatest([this.canvasService.state$, this.dragDropService.state$])
      .pipe(takeUntil(this.destroy$))
      .subscribe(([canvasState, dragState]) => {
        if (this.canvas) {
          this.canvasService.applyTransform(this.canvas.nativeElement);
        }
        this.cdr.markForCheck();
      });

    // Добавляем обработчик для Ctrl+F с capture для раннего перехвата
    this.ctrlFHandler = (event: KeyboardEvent) => {
      // Проверяем Ctrl+F или Cmd+F (keyCode 70 = 'f' или 'F')
      const isCtrlF =
        (event.ctrlKey || event.metaKey) &&
        (event.key === 'f' || event.key === 'F' || event.keyCode === 70);

      if (isCtrlF) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        event.cancelBubble = true;
        this.focusSearchInput();
      }
    };

    // Добавляем на window, document и body с capture для максимального приоритета
    window.addEventListener('keydown', this.ctrlFHandler, {
      capture: true,
      passive: false,
    });
    document.addEventListener('keydown', this.ctrlFHandler, {
      capture: true,
      passive: false,
    });
    if (document.body) {
      document.body.addEventListener('keydown', this.ctrlFHandler, {
        capture: true,
        passive: false,
      });
    }
  }

  ngAfterViewInit(): void {
    requestAnimationFrame(() => {
      this.setupCanvas();
      // Если режим пузырей уже установлен, инициализируем их
      if (this.viewMode === 'bubbles') {
        this.initializeBubbles();
        this.startBubbleAnimation();
      }
    });
  }

  ngOnDestroy(): void {
    this.cleanupCanvas();
    this.stopBubbleAnimation();
    this.stopCubeSearchRotation();

    // Останавливаем карусели слот-машины
    this.reelSpinIntervals.forEach((interval) => clearInterval(interval));
    this.reelSpinIntervals = [];

    // Очищаем таймеры поиска кубиков
    if (this.cubeSearchTimeout) {
      clearTimeout(this.cubeSearchTimeout);
      this.cubeSearchTimeout = null;
    }

    // Удаляем обработчик Ctrl+F
    if (this.ctrlFHandler) {
      window.removeEventListener('keydown', this.ctrlFHandler, {
        capture: true,
      });
      document.removeEventListener('keydown', this.ctrlFHandler, {
        capture: true,
      });
      if (document.body) {
        document.body.removeEventListener('keydown', this.ctrlFHandler, {
          capture: true,
        });
      }
      this.ctrlFHandler = null;
    }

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

    this.initializeCanvasHandlers(this.canvasContainer.nativeElement);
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
      const dragState = this.dragDropService.state;

      // Обновляем координаты мыши только если не происходит панорамирование
      if (!state.isPanning && !dragState.isDragging) {
        requestAnimationFrame(() => {
          this.updateMouseCoordinates(e);
        });
      }

      // Обновляем panOffset только при активном панорамировании
      if (state.isPanning && !dragState.isDragging) {
        this.updatePanOffset(e.clientX, e.clientY);
      }

      // Обновляем позицию при перетаскивании
      if (dragState.isDragging && this.canvas && dragState.draggedCard) {
        this.updateDragPosition(e);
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
      this.setMouseCoordinates(null);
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
      this.setMouseCoordinates(null);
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
      this.setMouseCoordinates(null);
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

    // Обновляем координаты только если они изменились
    if (
      !this.mouseCoordinates ||
      this.mouseCoordinates.x !== snappedX ||
      this.mouseCoordinates.y !== snappedY
    ) {
      this.setMouseCoordinates({ x: snappedX, y: snappedY });
    }
  }

  private setMouseCoordinates(coords: { x: number; y: number } | null): void {
    this.mouseCoordinates = coords;
    this.cdr.markForCheck();
  }

  private updatePanOffset(clientX: number, clientY: number): void {
    const panOffset = {
      x: clientX - this.panStart.x,
      y: clientY - this.panStart.y,
    };
    this.canvasService.setPanOffset(panOffset.x, panOffset.y);
    if (this.canvas) {
      this.canvasService.applyTransform(this.canvas.nativeElement);
    }
  }

  private updateDragPosition(event: MouseEvent): void {
    if (!this.canvas) return;

    const canvasRect = this.canvas.nativeElement.getBoundingClientRect();
    const dragState = this.dragDropService.state;

    if (!dragState.draggedCard) return;

    const position = this.dragDropService.updateDrag(
      event.clientX,
      event.clientY,
      canvasRect,
      (value) => this.dragDropService.snapToGrid(value)
    );

    if (position) {
      this.cardService.updateCardPosition(
        dragState.draggedCard.id,
        position.x,
        position.y
      );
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
      this.stopBubbleAnimation();
      this.resetCanvasState();
      this.isTableLayoutMode = false;
      this.sortOrder = null;
      this.sortedCards = [];
      this.viewMode = mode;
    } else if (mode === 'table') {
      this.stopBubbleAnimation();
      this.viewMode = 'canvas';
      if (!this.isTableLayoutMode) {
        this.arrangeCardsInTable();
      }
    } else if (mode === 'canvas') {
      // Восстанавливаем позиции при выходе из режима таблицы
      if (wasTableMode) {
        this.restoreOriginalCardPositions();
      }
      this.stopBubbleAnimation();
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
          setTimeout(() => {
            this.setupCanvas();
          }, CANVAS_SETUP_DELAY);
        }, CANVAS_INIT_DELAY);
      } else {
        requestAnimationFrame(() => {
          this.setupCanvas();
        });
      }
    } else if (mode === 'bubbles') {
      // Останавливаем анимацию пузырей при выходе из других режимов
      if (previousMode !== 'bubbles') {
        this.stopBubbleAnimation();
      }
      this.viewMode = mode;
      this.mouseCoordinates = null;

      // Инициализируем пузыри
      requestAnimationFrame(() => {
        this.initializeBubbles();
        this.startBubbleAnimation();
      });
    } else if (mode === 'cubes') {
      this.stopBubbleAnimation();
      this.stopCubeSearchRotation();
      // Очищаем таймер поиска
      if (this.cubeSearchTimeout) {
        clearTimeout(this.cubeSearchTimeout);
        this.cubeSearchTimeout = null;
      }
      this.viewMode = mode;
      this.mouseCoordinates = null;
      this.currentCubeIndex = 0;

      // Инициализируем кубики
      requestAnimationFrame(() => {
        this.initializeCubes();
      });
    } else if (mode === 'slot') {
      this.stopBubbleAnimation();
      this.stopCubeSearchRotation();
      this.viewMode = mode;
      this.mouseCoordinates = null;

      // Инициализируем слот-машину
      requestAnimationFrame(() => {
        this.initializeSlotMachine();
      });
    } else {
      // При переключении с режима кубиков останавливаем вращение
      if (previousMode === 'cubes') {
        this.stopCubeSearchRotation();
        if (this.cubeSearchTimeout) {
          clearTimeout(this.cubeSearchTimeout);
          this.cubeSearchTimeout = null;
        }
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
    requestAnimationFrame(() => {
      const container = this.canvasContainer?.nativeElement;
      if (!container) {
        this.canvasService.setPanOffset(0, 0);
        this.isCanvasInitialized = true;
        this.canvasService.setScale(CANVAS_CONSTANTS.DEFAULT_SCALE);
        return;
      }

      const containerWidth = container.offsetWidth || container.clientWidth;
      const containerHeight = container.offsetHeight || container.clientHeight;

      if (containerWidth > 0 && containerHeight > 0) {
        const centerX = containerWidth / 2;
        const centerY = containerHeight / 2;

        this.canvasService.setPanning(false);
        this.panStart = { x: 0, y: 0 };
        this.canvasService.setPanOffset(centerX, centerY);

        if (this.canvas) {
          this.canvasService.applyTransform(this.canvas.nativeElement);
        }

        this.isCanvasInitialized = true;
      } else {
        // Если размеры еще не готовы, пробуем еще раз
        requestAnimationFrame(() => {
          this.initializeCanvasPosition();
        });
        return;
      }

      this.canvasService.setScale(CANVAS_CONSTANTS.DEFAULT_SCALE);
    });
  }

  private arrangeCardsInTable(): void {
    this.cards.forEach((card) => {
      this.originalCardPositions.set(card.id, { x: card.x, y: card.y });
    });
    this.isTableLayoutMode = true;
    if (this.sortOrder) {
      this.applySortingToCards();
    } else {
      this.sortedCards = [];
    }
    this.cdr.markForCheck();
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
    this.cdr.markForCheck();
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
    this.cdr.markForCheck();

    // Выключаем флаг сортировки после завершения анимации
    const maxDelay = cardsToSort.length * ANIMATION_DELAY_PER_CARD;
    setTimeout(() => {
      this.isSorting = false;
      this.cdr.markForCheck();
    }, SORT_ANIMATION_DURATION + maxDelay);
  }

  onSearchInput(): void {
    this.updateFilteredCards();

    if (!this.searchQuery.trim()) {
      this.clearHighlight();
      if (this.viewMode === 'cubes') {
        this.stopCubeSearchRotation();
        // Очищаем таймер поиска
        if (this.cubeSearchTimeout) {
          clearTimeout(this.cubeSearchTimeout);
          this.cubeSearchTimeout = null;
        }
      }
      return;
    }

    if (this.viewMode === 'cubes') {
      // Для режима кубиков запускаем вращение во время ввода
      this.startCubeSearchRotation();
      // Используем debounce для остановки и показа результата
      this.debounceCubeSearch();
    } else if (this.viewMode === 'canvas' || this.viewMode === 'bubbles') {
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
    } else if (card && this.viewMode === 'bubbles') {
      // В режиме пузырей подсвечиваем найденный пузырь
      this.highlightCard(card);
      // Центрируем на пузыре (опционально, можно добавить плавную прокрутку)
      const bubble = this.bubbles.get(card.id);
      if (bubble && this.canvasContainer) {
        const container = this.canvasContainer.nativeElement;
        container.scrollTo({
          left: bubble.x - container.offsetWidth / 2,
          top: bubble.y - container.offsetHeight / 2,
          behavior: 'smooth',
        });
      }
    } else if (this.viewMode === 'cubes') {
      // В режиме кубиков анимация уже запущена через onSearchInput
      // Здесь только показываем результат
      this.finishCubeSearchAnimation(this.searchQuery);
    } else {
      this.clearHighlight();
    }
  }

  private highlightCard(card: Card): void {
    this.highlightedCardId = card.id;
    this.isDimmed = true;
    this.cdr.markForCheck();
  }

  private clearHighlight(): void {
    this.highlightedCardId = null;
    this.isDimmed = false;
    this.cdr.markForCheck();
  }

  private centerOnCard(card: Card): void {
    const container = this.canvasContainer?.nativeElement;
    if (!container || !this.canvas) return;

    const containerWidth = container.offsetWidth;
    const containerHeight = container.offsetHeight;

    // Получаем актуальную позицию карточки (с учетом режима таблицы)
    const position = this.getCardPosition(card);
    const cardCenterX = position.x + CARD_CONSTANTS.WIDTH / 2;
    const cardCenterY = position.y + CARD_CONSTANTS.HEIGHT / 2;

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

  private getCardPosition(card: Card): { x: number; y: number } {
    if (this.isTableLayoutMode) {
      const cardIndex = this.cards.findIndex((c) => c.id === card.id);
      if (cardIndex !== -1) {
        return TableLayoutUtil.getTableCardPosition(
          cardIndex,
          this.cards.length
        );
      }
    }
    return { x: card.x, y: card.y };
  }

  private getCardPositionForStyle(card: Card): { x: number; y: number } {
    if (this.isTableLayoutMode) {
      const cardsForPositioning =
        this.sortedCards.length > 0 ? this.sortedCards : this.cards;
      const cardIndex = cardsForPositioning.findIndex((c) => c.id === card.id);
      if (cardIndex !== -1) {
        return TableLayoutUtil.getTableCardPosition(
          cardIndex,
          cardsForPositioning.length
        );
      }
    }
    return { x: card.x, y: card.y };
  }

  private getSortTransitionDelay(card: Card): string {
    if (
      !this.isSorting ||
      !this.isTableLayoutMode ||
      this.sortedCards.length === 0
    ) {
      return '0s';
    }

    const sortedIndex = this.sortedCards.findIndex((c) => c.id === card.id);
    if (sortedIndex === -1) {
      return '0s';
    }

    return `${(sortedIndex * ANIMATION_DELAY_PER_CARD) / 1000}s`;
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
    const position = this.getCardPositionForStyle(card);
    const cardX = position.x;
    const cardY = position.y;

    // В режиме таблицы скрываем карточки, которые не соответствуют поисковому запросу
    const isFilteredOut =
      this.isTableLayoutMode &&
      this.searchQuery.trim() &&
      !this.filteredCards.some((c) => c.id === card.id);

    // Вычисляем задержку для каскадной анимации при сортировке
    const transitionDelay = this.getSortTransitionDelay(card);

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
    this.cdr.markForCheck();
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
    this.cdr.markForCheck();

    // Закрываем при клике вне colorpicker
    if (this.colorPickerVisible[card.id]) {
      requestAnimationFrame(() => {
        const clickHandler = (e: MouseEvent) => {
          const target = e.target as HTMLElement;
          if (
            !target.closest('.color-picker-popup') &&
            !target.closest(`[data-card-id="${card.id}"]`)
          ) {
            this.colorPickerVisible[card.id] = false;
            this.cdr.markForCheck();
            document.removeEventListener('click', clickHandler);
          }
        };
        requestAnimationFrame(() => {
          document.addEventListener('click', clickHandler);
        });
      });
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
      if (this.viewMode === 'cubes') {
        // В режиме кубиков стрелки влево/вправо переключают кубики
        if (event.key === 'ArrowLeft' && this.canNavigatePrev()) {
          this.navigateToCube('prev');
        } else if (event.key === 'ArrowRight' && this.canNavigateNext()) {
          this.navigateToCube('next');
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          // Стрелки вверх/вниз вращают текущий кубик
          const delta = event.key === 'ArrowUp' ? -10 : 10;
          this.rotateCube(this.currentCubeIndex, 0, delta);
        }
      } else {
        this.navigateWithArrows(event.key);
      }
    }
  }

  private navigateWithArrows(key: string): void {
    const cardsToNavigate = this.getCardsForNavigation();
    if (cardsToNavigate.length === 0) return;

    // Если нет выделенной карточки, выбираем ближайшую к центру
    if (!this.selectedCardId) {
      const centerCard = this.findNearestCardToCenter(cardsToNavigate);
      this.selectCard(centerCard || cardsToNavigate[0]);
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

    const cols = Math.ceil(Math.sqrt(cardsToNavigate.length * 1.5));
    const newIndex = this.calculateNewTableIndex(
      key,
      currentIndex,
      cols,
      cardsToNavigate.length
    );

    if (
      newIndex !== currentIndex &&
      newIndex >= 0 &&
      newIndex < cardsToNavigate.length
    ) {
      this.selectCard(cardsToNavigate[newIndex]);
    }
  }

  private calculateNewTableIndex(
    key: string,
    currentIndex: number,
    cols: number,
    totalCards: number
  ): number {
    switch (key) {
      case 'ArrowUp':
        return Math.max(0, currentIndex - cols);
      case 'ArrowDown':
        return Math.min(totalCards - 1, currentIndex + cols);
      case 'ArrowLeft':
        return Math.max(0, currentIndex - 1);
      case 'ArrowRight':
        return Math.min(totalCards - 1, currentIndex + 1);
      default:
        return currentIndex;
    }
  }

  private navigateInCanvasMode(
    key: string,
    cardsToNavigate: Card[],
    currentCard: Card
  ): void {
    const currentX = currentCard.x + CARD_CONSTANTS.WIDTH / 2;
    const currentY = currentCard.y + CARD_CONSTANTS.HEIGHT / 2;

    let nearestCard: Card | null = null;
    let minDistance = Infinity;

    for (const card of cardsToNavigate) {
      if (card.id === currentCard.id) continue;

      const cardX = card.x + CARD_CONSTANTS.WIDTH / 2;
      const cardY = card.y + CARD_CONSTANTS.HEIGHT / 2;

      const directionCheck = this.checkDirection(
        key,
        cardX,
        cardY,
        currentX,
        currentY
      );
      if (
        directionCheck.isInDirection &&
        directionCheck.distance < minDistance
      ) {
        minDistance = directionCheck.distance;
        nearestCard = card;
      }
    }

    if (nearestCard) {
      this.selectCard(nearestCard);
    }
  }

  private checkDirection(
    key: string,
    cardX: number,
    cardY: number,
    currentX: number,
    currentY: number
  ): { isInDirection: boolean; distance: number } {
    let isInDirection = false;
    let distance = 0;

    switch (key) {
      case 'ArrowUp':
        if (cardY < currentY) {
          isInDirection = true;
          const dx = Math.abs(cardX - currentX);
          const dy = currentY - cardY;
          distance = Math.sqrt(dx * dx + dy * dy);
        }
        break;
      case 'ArrowDown':
        if (cardY > currentY) {
          isInDirection = true;
          const dx = Math.abs(cardX - currentX);
          const dy = cardY - currentY;
          distance = Math.sqrt(dx * dx + dy * dy);
        }
        break;
      case 'ArrowLeft':
        if (cardX < currentX) {
          isInDirection = true;
          const dx = currentX - cardX;
          const dy = Math.abs(cardY - currentY);
          distance = Math.sqrt(dx * dx + dy * dy);
        }
        break;
      case 'ArrowRight':
        if (cardX > currentX) {
          isInDirection = true;
          const dx = cardX - currentX;
          const dy = Math.abs(cardY - currentY);
          distance = Math.sqrt(dx * dx + dy * dy);
        }
        break;
    }

    return { isInDirection, distance };
  }

  private findNearestCardToCenter(cards: Card[]): Card | null {
    if (cards.length === 0) return null;

    const centerX = 0;
    const centerY = 0;
    let nearestCard: Card | null = null;
    let minDistance = Infinity;

    for (const card of cards) {
      const cardX = card.x + CARD_CONSTANTS.WIDTH / 2;
      const cardY = card.y + CARD_CONSTANTS.HEIGHT / 2;
      const dx = cardX - centerX;
      const dy = cardY - centerY;
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (distance < minDistance) {
        minDistance = distance;
        nearestCard = card;
      }
    }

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
    this.cdr.markForCheck();
  }

  private focusSearchInput(): void {
    // Используем несколько попыток, так как ViewChild может быть еще не инициализирован
    const tryFocus = () => {
      if (this.searchInput?.nativeElement) {
        const input = this.searchInput.nativeElement;
        input.focus();
        input.select();
        return true;
      }
      return false;
    };

    // Пробуем сразу
    if (!tryFocus()) {
      // Если не получилось, пробуем через небольшую задержку
      setTimeout(() => {
        if (!tryFocus()) {
          // Последняя попытка через requestAnimationFrame
          requestAnimationFrame(() => {
            tryFocus();
          });
        }
      }, 10);
    }
  }

  // ========== Методы для режима кубиков ==========

  private initializeCubes(): void {
    const cardsPerCube = 6; // 6 граней у кубика
    const allCards = this.cards;
    this.cubes = [];
    this.cubeRotationX = {};
    this.cubeRotationY = {};
    this.cubeSearchAnimation = {};

    // Распределяем карточки по кубикам
    for (let i = 0; i < allCards.length; i += cardsPerCube) {
      const cubeCards = allCards.slice(i, i + cardsPerCube);
      // Дополняем до 6 карточек пустыми, если нужно
      while (cubeCards.length < cardsPerCube) {
        cubeCards.push({
          id: `empty-${i}-${cubeCards.length}`,
          title: '',
          x: 0,
          y: 0,
        });
      }

      const cubeIndex = Math.floor(i / cardsPerCube);
      this.cubes.push({
        id: cubeIndex,
        cards: cubeCards,
        rotationX: 0,
        rotationY: 0,
        targetFace: null,
      });

      // Инициализируем углы вращения
      this.cubeRotationX[cubeIndex] = 0;
      this.cubeRotationY[cubeIndex] = 0;
    }

    // Сбрасываем текущий индекс кубика, если он выходит за границы
    if (this.currentCubeIndex >= this.cubes.length) {
      this.currentCubeIndex = Math.max(0, this.cubes.length - 1);
    }

    this.cdr.markForCheck();
  }

  rotateCube(cubeIndex: number, deltaX: number, deltaY: number): void {
    if (cubeIndex < 0 || cubeIndex >= this.cubes.length) return;

    const cube = this.cubes[cubeIndex];
    const currentX = this.cubeRotationX[cubeIndex] ?? cube.rotationX;
    const currentY = this.cubeRotationY[cubeIndex] ?? cube.rotationY;

    const newX = currentX + deltaY;
    const newY = currentY + deltaX;

    // Ограничиваем вращение по X
    cube.rotationX = Math.max(-90, Math.min(90, newX));
    cube.rotationY = newY;

    this.cubeRotationX[cubeIndex] = cube.rotationX;
    this.cubeRotationY[cubeIndex] = cube.rotationY;
    this.cdr.markForCheck();
  }

  getCubeStyle(cubeIndex: number): any {
    if (cubeIndex < 0 || cubeIndex >= this.cubes.length) {
      return { display: 'none' };
    }

    const cube = this.cubes[cubeIndex];
    const isCurrent = cubeIndex === this.currentCubeIndex;
    const isSearching = this.cubeSearchAnimation[cubeIndex] || false;

    return {
      transform: `translateX(${(cubeIndex - this.currentCubeIndex) * 100}%)`,
      transition: isSearching
        ? 'none'
        : 'transform 0.6s cubic-bezier(0.4, 0, 0.2, 1)',
      opacity: isCurrent ? 1 : 0.3,
      pointerEvents: isCurrent ? 'auto' : 'none',
    };
  }

  getCube3DStyle(cubeIndex: number): any {
    if (cubeIndex < 0 || cubeIndex >= this.cubes.length) {
      return { display: 'none' };
    }

    const cube = this.cubes[cubeIndex];
    const rotationX = this.cubeRotationX[cubeIndex] || cube.rotationX;
    const rotationY = this.cubeRotationY[cubeIndex] || cube.rotationY;
    const isSearching = this.cubeSearchAnimation[cubeIndex] || false;

    return {
      transform: `rotateX(${rotationX}deg) rotateY(${rotationY}deg)`,
      transformStyle: 'preserve-3d',
      transition: isSearching ? 'none' : 'transform 0.3s ease-out',
    };
  }

  getCubeFaceStyle(faceIndex: number): any {
    const size = 450; // размер грани кубика (увеличен в 1.5 раза от 300)
    const halfSize = size / 2;

    // Позиции граней кубика в 3D пространстве
    const facePositions: {
      [key: number]: {
        x: number;
        y: number;
        z: number;
        rotateX: number;
        rotateY: number;
      };
    } = {
      0: { x: 0, y: 0, z: halfSize, rotateX: 0, rotateY: 0 }, // передняя
      1: { x: 0, y: 0, z: -halfSize, rotateX: 0, rotateY: 180 }, // задняя
      2: { x: 0, y: halfSize, z: 0, rotateX: -90, rotateY: 0 }, // верхняя
      3: { x: 0, y: -halfSize, z: 0, rotateX: 90, rotateY: 0 }, // нижняя
      4: { x: halfSize, y: 0, z: 0, rotateX: 0, rotateY: 90 }, // правая
      5: { x: -halfSize, y: 0, z: 0, rotateX: 0, rotateY: -90 }, // левая
    };

    const pos = facePositions[faceIndex] || facePositions[0];

    return {
      position: 'absolute',
      width: `${size}px`,
      height: `${size}px`,
      transform: `translate3d(${pos.x}px, ${pos.y}px, ${pos.z}px) rotateX(${pos.rotateX}deg) rotateY(${pos.rotateY}deg)`,
      transformStyle: 'preserve-3d',
      backfaceVisibility: 'hidden',
    };
  }

  onCubeFaceClick(card: Card, event: Event): void {
    event.stopPropagation(); // Предотвращаем всплытие события, чтобы не запускалось вращение
    if (card.id && !card.id.startsWith('empty-')) {
      this.navigateToCard(card);
    }
  }

  private cubeDragStart: {
    cubeIndex: number;
    startX: number;
    startY: number;
    startRotationX: number;
    startRotationY: number;
  } | null = null;

  onCubesWrapperMouseDown(event: MouseEvent): void {
    // Проверяем, что клик не на кнопке навигации, на грани кубика или на кнопке
    const target = event.target as HTMLElement;
    if (
      target.closest('.cube-nav-button') ||
      target.closest('.cube-face') ||
      target.closest('.cube-face-content') ||
      target.closest('p-button') ||
      target.closest('button')
    ) {
      return;
    }

    // Если клик на текущем кубике или рядом с ним, начинаем вращение
    if (this.viewMode === 'cubes' && this.cubes.length > 0) {
      this.startCubeRotation(this.currentCubeIndex, event);
    }
  }

  onCubeMouseDown(event: MouseEvent, cubeIndex: number): void {
    if (this.viewMode !== 'cubes' || cubeIndex !== this.currentCubeIndex)
      return;
    event.preventDefault();
    event.stopPropagation();
    this.startCubeRotation(cubeIndex, event);
  }

  private startCubeRotation(cubeIndex: number, event: MouseEvent): void {
    if (this.viewMode !== 'cubes' || cubeIndex !== this.currentCubeIndex)
      return;

    event.preventDefault();
    this.isCubeRotating = true;
    this.cubeDragStart = {
      cubeIndex,
      startX: event.clientX,
      startY: event.clientY,
      startRotationX: this.cubeRotationX[cubeIndex] || 0,
      startRotationY: this.cubeRotationY[cubeIndex] || 0,
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!this.cubeDragStart) return;
      const deltaX = (e.clientX - this.cubeDragStart.startX) * 0.5;
      const deltaY = (e.clientY - this.cubeDragStart.startY) * 0.5;
      this.rotateCube(cubeIndex, deltaX, -deltaY);
      this.cubeDragStart.startX = e.clientX;
      this.cubeDragStart.startY = e.clientY;
    };

    const onMouseUp = () => {
      this.isCubeRotating = false;
      this.cubeDragStart = null;
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }

  navigateToCube(direction: 'prev' | 'next'): void {
    if (direction === 'prev' && this.currentCubeIndex > 0) {
      this.currentCubeIndex--;
    } else if (
      direction === 'next' &&
      this.currentCubeIndex < this.cubes.length - 1
    ) {
      this.currentCubeIndex++;
    }
    this.cdr.markForCheck();
  }

  canNavigatePrev(): boolean {
    return this.currentCubeIndex > 0;
  }

  canNavigateNext(): boolean {
    return this.currentCubeIndex < this.cubes.length - 1;
  }

  private findCardInCubes(
    searchQuery: string
  ): { cubeIndex: number; faceIndex: number } | null {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return null;

    // Нормализуем поисковый запрос (убираем лишние пробелы)
    const normalizedQuery = query.replace(/\s+/g, ' ').trim();

    let exactMatch: { cubeIndex: number; faceIndex: number } | null = null;
    let partialMatch: { cubeIndex: number; faceIndex: number } | null = null;

    // Сначала ищем точное совпадение, затем частичное
    for (let cubeIndex = 0; cubeIndex < this.cubes.length; cubeIndex++) {
      const cube = this.cubes[cubeIndex];
      for (let faceIndex = 0; faceIndex < cube.cards.length; faceIndex++) {
        const card = cube.cards[faceIndex];
        if (!card || !card.title || card.id.startsWith('empty-')) {
          continue;
        }

        // Нормализуем название карточки для сравнения
        const normalizedTitle = card.title
          .toLowerCase()
          .replace(/\s+/g, ' ')
          .trim();

        // Проверяем точное совпадение (приоритет)
        if (normalizedTitle === normalizedQuery) {
          exactMatch = { cubeIndex, faceIndex };
          // Точное совпадение имеет приоритет, возвращаем сразу
          return exactMatch;
        }

        // Проверяем вхождение подстроки (только если еще нет точного совпадения)
        // И только если подстрока начинается с начала слова или является началом названия
        if (!exactMatch && normalizedTitle.includes(normalizedQuery)) {
          // Проверяем, что это не случайное совпадение в середине слова
          const index = normalizedTitle.indexOf(normalizedQuery);
          const isWordStart = index === 0 || normalizedTitle[index - 1] === ' ';
          if (isWordStart && !partialMatch) {
            partialMatch = { cubeIndex, faceIndex };
          }
        }
      }
    }

    // Возвращаем точное совпадение, если есть, иначе частичное
    return exactMatch || partialMatch;
  }

  private rotateCubeToFace(cubeIndex: number, faceIndex: number): void {
    if (cubeIndex < 0 || cubeIndex >= this.cubes.length) return;
    if (faceIndex < 0 || faceIndex > 5) return;

    const cube = this.cubes[cubeIndex];
    cube.targetFace = faceIndex;

    // Вычисляем нужные углы вращения для показа нужной грани
    // Важно: для верхней и нижней грани нужно правильно вычислить углы
    // В CSS 3D трансформациях:
    // - Поворот по X на -90 показывает верхнюю грань (грань находится сверху, поворачиваем вниз)
    // - Поворот по X на 90 показывает нижнюю грань (грань находится снизу, поворачиваем вверх)
    // Но из-за того, что грань 2 находится на y: halfSize (сверху), а грань 3 на y: -halfSize (снизу),
    // нужно поменять углы местами
    const targetRotations: { [key: number]: { x: number; y: number } } = {
      0: { x: 0, y: 0 }, // передняя
      1: { x: 0, y: 180 }, // задняя (противоположная передней)
      2: { x: 90, y: 0 }, // верхняя (грань на y: halfSize, поворот по X на 90 чтобы показать)
      3: { x: -90, y: 0 }, // нижняя (грань на y: -halfSize, поворот по X на -90 чтобы показать)
      4: { x: 0, y: 90 }, // правая
      5: { x: 0, y: -90 }, // левая (противоположная правой)
    };

    const target = targetRotations[faceIndex] || targetRotations[0];

    // Получаем текущие углы и нормализуем их
    let currentX = this.cubeRotationX[cubeIndex] ?? cube.rotationX;
    let currentY = this.cubeRotationY[cubeIndex] ?? cube.rotationY;

    // Нормализуем углы в диапазон -180..180
    currentX = this.normalizeAngle(currentX);
    currentY = this.normalizeAngle(currentY);

    // Просто устанавливаем целевые углы напрямую
    // Это гарантирует, что нужная грань будет показана правильно
    cube.rotationX = target.x;
    cube.rotationY = target.y;
    this.cubeRotationX[cubeIndex] = target.x;
    this.cubeRotationY[cubeIndex] = target.y;
  }

  private normalizeAngle(angle: number): number {
    // Нормализуем угол в диапазон -180 до 180
    angle = angle % 360;
    if (angle > 180) {
      angle -= 360;
    } else if (angle < -180) {
      angle += 360;
    }
    return angle;
  }

  private startCubeSearchRotation(): void {
    // Останавливаем предыдущее вращение, если оно было
    this.stopCubeSearchRotation();

    // Включаем анимацию поиска для текущего кубика
    if (
      this.currentCubeIndex >= 0 &&
      this.currentCubeIndex < this.cubes.length
    ) {
      this.cubeSearchAnimation[this.currentCubeIndex] = true;

      // Сохраняем начальные углы ДО начала вращения
      const cube = this.cubes[this.currentCubeIndex];
      const currentX =
        this.cubeRotationX[this.currentCubeIndex] ?? cube.rotationX ?? 0;
      const currentY =
        this.cubeRotationY[this.currentCubeIndex] ?? cube.rotationY ?? 0;

      // Сохраняем начальные углы как базовые для вращения
      this.cubeRotationX[this.currentCubeIndex] = currentX;
      this.cubeRotationY[this.currentCubeIndex] = currentY;
    }

    // Запускаем непрерывное вращение кубика
    let rotationTime = 0;
    const startTime = Date.now();

    this.cubeRotationInterval = setInterval(() => {
      if (
        this.viewMode !== 'cubes' ||
        this.currentCubeIndex < 0 ||
        this.currentCubeIndex >= this.cubes.length
      ) {
        this.stopCubeSearchRotation();
        return;
      }

      const cube = this.cubes[this.currentCubeIndex];

      // Вычисляем время с начала вращения
      const elapsed = (Date.now() - startTime) / 1000; // секунды

      // Получаем начальные углы
      const startX = this.cubeRotationX[this.currentCubeIndex] ?? 0;
      const startY = this.cubeRotationY[this.currentCubeIndex] ?? 0;

      // Плавное вращение по осям с разными скоростями
      const rotationSpeedY = 120; // градусов в секунду по Y
      const rotationSpeedX = 60; // градусов в секунду по X (медленнее)

      // Вычисляем новые углы с плавным вращением от начальной позиции
      const newY = startY + rotationSpeedY * elapsed;
      const newX = startX + Math.sin(elapsed * 1.2) * rotationSpeedX * 0.5;

      cube.rotationX = newX;
      cube.rotationY = newY;
      this.cubeRotationX[this.currentCubeIndex] = newX;
      this.cubeRotationY[this.currentCubeIndex] = newY;

      this.cdr.markForCheck();
    }, 16); // Обновляем каждые 16мс (~60 FPS) для более плавной анимации
  }

  private stopCubeSearchRotation(): void {
    if (this.cubeRotationInterval) {
      clearInterval(this.cubeRotationInterval);
      this.cubeRotationInterval = null;
    }

    // Останавливаем анимацию поиска
    Object.keys(this.cubeSearchAnimation).forEach((key) => {
      this.cubeSearchAnimation[parseInt(key)] = false;
    });
  }

  private debounceCubeSearch(): void {
    // Очищаем предыдущий таймер
    if (this.cubeSearchTimeout) {
      clearTimeout(this.cubeSearchTimeout);
    }

    // Устанавливаем новый таймер для остановки вращения и показа результата
    this.cubeSearchTimeout = setTimeout(() => {
      this.finishCubeSearchAnimation(this.searchQuery);
    }, 500); // Задержка 500мс после последнего ввода
  }

  private finishCubeSearchAnimation(searchQuery: string): void {
    // Останавливаем вращение
    this.stopCubeSearchRotation();

    const result = this.findCardInCubes(searchQuery);
    if (!result) {
      this.clearHighlight();
      this.cdr.markForCheck();
      return;
    }

    // Переключаемся на нужный кубик
    if (result.cubeIndex !== this.currentCubeIndex) {
      this.currentCubeIndex = result.cubeIndex;
    }

    // Показываем нужную грань на найденном кубике
    this.rotateCubeToFace(result.cubeIndex, result.faceIndex);

    // Подсвечиваем найденную карточку
    const foundCard = this.cubes[result.cubeIndex].cards[result.faceIndex];
    if (foundCard) {
      this.highlightCard(foundCard);
    }

    this.cdr.markForCheck();
  }

  private performCubeSearchAnimation(searchQuery: string): void {
    const result = this.findCardInCubes(searchQuery);
    if (!result) {
      // Сбрасываем анимацию поиска
      Object.keys(this.cubeSearchAnimation).forEach((key) => {
        this.cubeSearchAnimation[parseInt(key)] = false;
      });
      this.clearHighlight();
      this.cdr.markForCheck();
      return;
    }

    // Включаем анимацию поиска для всех кубиков
    for (let i = 0; i < this.cubes.length; i++) {
      this.cubeSearchAnimation[i] = true;
    }

    // Раскручиваем все кубики в разные стороны
    for (let i = 0; i < this.cubes.length; i++) {
      const cube = this.cubes[i];
      // Получаем текущие углы
      const currentX = this.cubeRotationX[i] ?? cube.rotationX;
      const currentY = this.cubeRotationY[i] ?? cube.rotationY;

      // Добавляем случайное вращение (несколько полных оборотов)
      const spins = 2 + Math.random() * 3; // 2-5 оборотов
      const randomX = currentX + (Math.random() - 0.5) * 360 * spins;
      const randomY = currentY + (Math.random() - 0.5) * 360 * spins;

      cube.rotationX = randomX;
      cube.rotationY = randomY;
      this.cubeRotationX[i] = randomX;
      this.cubeRotationY[i] = randomY;
    }

    this.cdr.markForCheck();

    // Переключаемся на нужный кубик
    if (result.cubeIndex !== this.currentCubeIndex) {
      this.currentCubeIndex = result.cubeIndex;
    }

    // Через некоторое время останавливаем анимацию и показываем нужную грань
    setTimeout(() => {
      // Останавливаем анимацию поиска
      for (let i = 0; i < this.cubes.length; i++) {
        this.cubeSearchAnimation[i] = false;
      }

      // Показываем нужную грань на найденном кубике
      this.rotateCubeToFace(result.cubeIndex, result.faceIndex);

      // Подсвечиваем найденную карточку
      const foundCard = this.cubes[result.cubeIndex].cards[result.faceIndex];
      if (foundCard) {
        this.highlightCard(foundCard);
      }

      this.cdr.markForCheck();
    }, 1500); // 1.5 секунды на анимацию раскрутки
  }

  // ========== Методы для режима пузырей ==========

  private initializeBubbles(): void {
    if (!this.canvasContainer) return;

    const container = this.canvasContainer.nativeElement;
    this.containerWidth = container.offsetWidth || window.innerWidth;
    this.containerHeight = container.offsetHeight || window.innerHeight;

    this.bubbles.clear();

    this.cards.forEach((card) => {
      const radius =
        BUBBLE_MIN_RADIUS +
        Math.random() * (BUBBLE_MAX_RADIUS - BUBBLE_MIN_RADIUS);
      const speed =
        BUBBLE_MIN_SPEED +
        Math.random() * (BUBBLE_MAX_SPEED - BUBBLE_MIN_SPEED);
      const angle = Math.random() * Math.PI * 2;

      // Начальная позиция случайная, но в пределах экрана
      const x = radius + Math.random() * (this.containerWidth - radius * 2);
      const y = radius + Math.random() * (this.containerHeight - radius * 2);

      this.bubbles.set(card.id, {
        cardId: card.id,
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius,
        color: card.color || '#b4d4e5',
        deformationX: 0,
        deformationY: 0,
        deformationAngle: 0,
      });
    });
  }

  private startBubbleAnimation(): void {
    if (this.animationFrameId !== null) return;

    const animate = () => {
      if (this.viewMode !== 'bubbles') {
        this.stopBubbleAnimation();
        return;
      }

      this.updateBubbles();
      this.cdr.markForCheck();
      this.animationFrameId = requestAnimationFrame(animate);
    };

    this.animationFrameId = requestAnimationFrame(animate);
  }

  private stopBubbleAnimation(): void {
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  private updateBubbles(): void {
    if (!this.canvasContainer) return;

    const container = this.canvasContainer.nativeElement;
    this.containerWidth = container.offsetWidth || window.innerWidth;
    this.containerHeight = container.offsetHeight || window.innerHeight;

    const bubblesArray = Array.from(this.bubbles.values());

    // Обновляем позиции и обрабатываем столкновения со стенами
    bubblesArray.forEach((bubble) => {
      // Обновляем позицию
      bubble.x += bubble.vx;
      bubble.y += bubble.vy;

      // Постепенно восстанавливаем форму пузыря
      bubble.deformationX *= BUBBLE_DEFORMATION_DECAY;
      bubble.deformationY *= BUBBLE_DEFORMATION_DECAY;

      // Если деформация очень мала, сбрасываем её
      if (Math.abs(bubble.deformationX) < 0.01) bubble.deformationX = 0;
      if (Math.abs(bubble.deformationY) < 0.01) bubble.deformationY = 0;

      // Столкновение со стенами
      if (
        bubble.x - bubble.radius <= 0 ||
        bubble.x + bubble.radius >= this.containerWidth
      ) {
        bubble.vx = -bubble.vx;
        bubble.x = Math.max(
          bubble.radius,
          Math.min(this.containerWidth - bubble.radius, bubble.x)
        );
        // Деформация при столкновении с вертикальной стеной (левая/правая)
        // Пузырь сжимается вертикально (по Y), перпендикулярно стене
        const speed = Math.abs(bubble.vx);
        const normalizedSpeed = Math.min(speed / BUBBLE_MAX_SPEED, 1);
        bubble.deformationX = 0;
        bubble.deformationY = BUBBLE_DEFORMATION_AMOUNT * normalizedSpeed;
        // Угол деформации - перпендикулярен стене (вертикально)
        bubble.deformationAngle = Math.PI / 2; // 90 градусов (вертикально)
      }

      if (
        bubble.y - bubble.radius <= 0 ||
        bubble.y + bubble.radius >= this.containerHeight
      ) {
        bubble.vy = -bubble.vy;
        bubble.y = Math.max(
          bubble.radius,
          Math.min(this.containerHeight - bubble.radius, bubble.y)
        );
        // Деформация при столкновении с горизонтальной стеной (верхняя/нижняя)
        // Пузырь сжимается горизонтально (по X), перпендикулярно стене
        const speed = Math.abs(bubble.vy);
        const normalizedSpeed = Math.min(speed / BUBBLE_MAX_SPEED, 1);
        bubble.deformationX = BUBBLE_DEFORMATION_AMOUNT * normalizedSpeed;
        bubble.deformationY = 0;
        // Угол деформации - перпендикулярен стене (горизонтально)
        bubble.deformationAngle = 0; // 0 градусов (горизонтально)
      }
    });

    // Обрабатываем столкновения между пузырями
    for (let i = 0; i < bubblesArray.length; i++) {
      for (let j = i + 1; j < bubblesArray.length; j++) {
        this.handleBubbleCollision(bubblesArray[i], bubblesArray[j]);
      }
    }
  }

  private handleBubbleCollision(bubble1: Bubble, bubble2: Bubble): void {
    const dx = bubble2.x - bubble1.x;
    const dy = bubble2.y - bubble1.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const minDistance = bubble1.radius + bubble2.radius;

    if (distance < minDistance && distance > 0) {
      // Нормализуем вектор
      const nx = dx / distance;
      const ny = dy / distance;

      // Разделяем пузыри, чтобы они не перекрывались
      const overlap = minDistance - distance;
      const separationX = (nx * overlap) / 2;
      const separationY = (ny * overlap) / 2;

      bubble1.x -= separationX;
      bubble1.y -= separationY;
      bubble2.x += separationX;
      bubble2.y += separationY;

      // Вычисляем относительную скорость
      const relativeVx = bubble2.vx - bubble1.vx;
      const relativeVy = bubble2.vy - bubble1.vy;

      // Вычисляем скорость вдоль нормали
      const dotProduct = relativeVx * nx + relativeVy * ny;

      // Если пузыри удаляются друг от друга, не обрабатываем столкновение
      if (dotProduct > 0) return;

      // Вычисляем импульс (упрощенная модель упругого столкновения)
      const impulse = (2 * dotProduct) / 2; // масса = 1 для обоих

      // Применяем импульс
      bubble1.vx += impulse * nx * BUBBLE_COLLISION_DAMPING;
      bubble1.vy += impulse * ny * BUBBLE_COLLISION_DAMPING;
      bubble2.vx -= impulse * nx * BUBBLE_COLLISION_DAMPING;
      bubble2.vy -= impulse * ny * BUBBLE_COLLISION_DAMPING;

      // Применяем деформацию при столкновении
      const collisionForce = Math.abs(dotProduct);
      const maxForce = 5; // Максимальная сила для нормализации
      const normalizedForce = Math.min(collisionForce / maxForce, 1);

      // Угол столкновения (направление нормали)
      const collisionAngle = Math.atan2(ny, nx);

      // Деформация происходит в направлении столкновения (пузырь сжимается)
      // Деформация перпендикулярна нормали (вдоль поверхности контакта)
      const perpAngle = collisionAngle + Math.PI / 2;
      const deformationAmount = BUBBLE_DEFORMATION_AMOUNT * normalizedForce;

      // Применяем деформацию к обоим пузырям
      // Деформация в перпендикулярном направлении создает эффект сминания
      bubble1.deformationX = Math.cos(perpAngle) * deformationAmount;
      bubble1.deformationY = Math.sin(perpAngle) * deformationAmount;
      bubble1.deformationAngle = collisionAngle;

      bubble2.deformationX = Math.cos(perpAngle + Math.PI) * deformationAmount;
      bubble2.deformationY = Math.sin(perpAngle + Math.PI) * deformationAmount;
      bubble2.deformationAngle = collisionAngle + Math.PI;
    }
  }

  getBubbleStyle(cardId: string): any {
    const bubble = this.bubbles.get(cardId);
    if (!bubble) {
      return { display: 'none' };
    }

    const isHighlighted = this.highlightedCardId === cardId;
    const isDimmed = this.isDimmed && !isHighlighted;

    // Вычисляем деформацию для визуализации
    const deformationScaleX = 1 - Math.abs(bubble.deformationX);
    const deformationScaleY = 1 - Math.abs(bubble.deformationY);

    // Базовый трансформ с учетом деформации
    let transform = 'translate(-50%, -50%)';

    // Применяем деформацию через масштабирование
    if (bubble.deformationX !== 0 || bubble.deformationY !== 0) {
      // Поворачиваем в направлении деформации
      const rotationAngle = (bubble.deformationAngle * 180) / Math.PI;
      transform += ` rotate(${rotationAngle}deg)`;
      // Применяем масштабирование для создания эффекта сминания
      transform += ` scale(${deformationScaleX}, ${deformationScaleY})`;
      // Возвращаем обратно
      transform += ` rotate(${-rotationAngle}deg)`;
    }

    // Добавляем увеличение при подсветке
    if (isHighlighted) {
      transform += ' scale(1.2)';
    }

    return {
      position: 'absolute',
      left: `${bubble.x}px`,
      top: `${bubble.y}px`,
      width: `${bubble.radius * 2}px`,
      height: `${bubble.radius * 2}px`,
      transform: transform,
      borderRadius: '50%',
      backgroundColor: bubble.color,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      cursor: 'pointer',
      transition: isHighlighted ? 'box-shadow 0.3s' : 'none',
      boxShadow: isHighlighted
        ? `0 0 20px ${bubble.color}, 0 0 40px ${bubble.color}, inset 0 0 20px rgba(255, 255, 255, 0.3)`
        : '0 4px 8px rgba(0, 0, 0, 0.2), inset 0 0 20px rgba(255, 255, 255, 0.2)',
      zIndex: isHighlighted ? 1000 : 10,
      opacity: isDimmed ? 0.3 : 1,
      border: isHighlighted
        ? `3px solid ${bubble.color}`
        : '2px solid rgba(255, 255, 255, 0.5)',
    };
  }

  getBubbleTextColor(cardId: string): string {
    const bubble = this.bubbles.get(cardId);
    if (!bubble) return '#000000';
    return ColorUtil.getContrastTextColor(bubble.color);
  }

  onBubbleClick(card: Card): void {
    this.navigateToCard(card);
  }

  @HostListener('window:resize')
  onResize(): void {
    if (this.viewMode === 'bubbles') {
      // Обновляем размеры контейнера при изменении размера окна
      if (this.canvasContainer) {
        const container = this.canvasContainer.nativeElement;
        this.containerWidth = container.offsetWidth || window.innerWidth;
        this.containerHeight = container.offsetHeight || window.innerHeight;

        // Корректируем позиции пузырей, чтобы они оставались в пределах экрана
        this.bubbles.forEach((bubble) => {
          bubble.x = Math.max(
            bubble.radius,
            Math.min(this.containerWidth - bubble.radius, bubble.x)
          );
          bubble.y = Math.max(
            bubble.radius,
            Math.min(this.containerHeight - bubble.radius, bubble.y)
          );
        });
      }
    }
  }

  // ========== Методы для режима слот-машины ==========

  private initializeSlotMachine(): void {
    // Распределяем карточки по 3 каруселям
    const allCards = [...this.cards];
    this.slotMachineReels = [[], [], []];

    // Распределяем карточки циклически по каруселям
    allCards.forEach((card, index) => {
      this.slotMachineReels[index % 3].push(card);
    });

    // Убеждаемся, что в каждой карусели достаточно карточек для плавного вращения
    // Дублируем карточки для бесконечного эффекта
    this.slotMachineReels.forEach((reel, reelIndex) => {
      if (reel.length > 0) {
        // Добавляем копии карточек для плавного вращения
        const copies = [...reel, ...reel, ...reel];
        this.slotMachineReels[reelIndex] = copies;
      }
    });

    this.reelPositions = [0, 0, 0];
    this.isReelSpinning = [false, false, false];
    this.leverPosition = 0;
    this.cdr.markForCheck();
  }

  onLeverMouseDown(event: MouseEvent): void {
    if (this.viewMode !== 'slot' || this.isLeverPulling) return;

    event.preventDefault();
    this.isLeverPulling = true;
    this.leverPosition = 0;

    const leverElement =
      (event.target as HTMLElement).closest('.slot-lever') ||
      (event.target as HTMLElement).closest('.lever-handle');
    if (!leverElement) return;

    const leverContainer = leverElement.closest('.slot-lever-container');
    if (!leverContainer) return;

    const containerRect = leverContainer.getBoundingClientRect();
    const leverStartY = containerRect.top; // Начальная позиция (верх контейнера, где находится верх рычага)
    const leverMaxDistance = 300; // Максимальное расстояние, на которое можно потянуть рычаг

    const onMouseMove = (e: MouseEvent) => {
      if (!this.isLeverPulling) return;

      // Вычисляем расстояние мыши от начальной позиции рычага
      // Рычаг тянется сверху вниз (к пользователю)
      const mouseY = e.clientY;
      const distanceFromStart = mouseY - leverStartY;

      // Ограничиваем позицию рычага от 0 до 1
      // При движении мыши вниз (от верха) позиция увеличивается
      this.leverPosition = Math.max(
        0,
        Math.min(1, distanceFromStart / leverMaxDistance)
      );
      this.cdr.markForCheck();
    };

    const onMouseUp = () => {
      if (this.leverPosition >= 0.7) {
        // Если рычаг протянут достаточно далеко, запускаем карусели
        this.pullLever();
      } else {
        // Возвращаем рычаг в исходное положение
        this.returnLever();
      }

      this.isLeverPulling = false;
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }

  private pullLever(): void {
    // Запускаем все карусели
    this.isReelSpinning = [true, true, true];
    this.leverPosition = 1;

    // Останавливаем карусели по очереди слева направо
    // Каждая карусель делает несколько полных оборотов перед остановкой
    const stopDelays = [2000, 3500, 5000]; // Задержки остановки в мс

    stopDelays.forEach((delay, index) => {
      setTimeout(() => {
        this.stopReelAtVisibleCard(index);
      }, delay);
    });

    // Запускаем вращение каруселей
    this.startReelSpinning();

    // Возвращаем рычаг через небольшую задержку
    setTimeout(() => {
      this.returnLever();
    }, 500);
  }

  private returnLever(): void {
    this.leverPosition = 0;
    this.cdr.markForCheck();
  }

  private startReelSpinning(): void {
    // Очищаем предыдущие интервалы
    this.reelSpinIntervals.forEach((interval) => clearInterval(interval));
    this.reelSpinIntervals = [];

    // Запускаем вращение для каждой карусели
    this.slotMachineReels.forEach((reel, reelIndex) => {
      if (reel.length === 0) return;

      const interval = setInterval(() => {
        if (!this.isReelSpinning[reelIndex]) {
          clearInterval(interval);
          return;
        }

        // Увеличиваем позицию (прокручиваем вниз)
        this.reelPositions[reelIndex] += 1;

        // Если достигли конца, возвращаемся к началу (для бесконечного эффекта)
        if (this.reelPositions[reelIndex] >= reel.length) {
          this.reelPositions[reelIndex] = 0;
        }

        this.cdr.markForCheck();
      }, 50); // Обновляем каждые 50мс для плавного вращения

      this.reelSpinIntervals.push(interval);
    });
  }

  private stopReel(reelIndex: number): void {
    if (reelIndex < 0 || reelIndex >= this.isReelSpinning.length) return;

    // Останавливаем карусель
    this.isReelSpinning[reelIndex] = false;

    // Убеждаемся, что позиция корректна (в пределах массива)
    const reel = this.slotMachineReels[reelIndex];
    if (reel && reel.length > 0) {
      this.reelPositions[reelIndex] =
        this.reelPositions[reelIndex] % reel.length;
    }

    this.cdr.markForCheck();
  }

  private stopReelAtVisibleCard(reelIndex: number): void {
    if (reelIndex < 0 || reelIndex >= this.isReelSpinning.length) return;

    const reel = this.slotMachineReels[reelIndex];
    if (!reel || reel.length === 0) {
      this.stopReel(reelIndex);
      return;
    }

    // Вычисляем позицию так, чтобы видимая карточка была в центре окна
    // Высота карточки 200px, окно показывает примерно 1 карточку в центре
    // Останавливаем на текущей позиции, но убеждаемся, что она корректна
    const currentPos = this.reelPositions[reelIndex];

    // Нормализуем позицию
    this.reelPositions[reelIndex] = currentPos % reel.length;

    // Останавливаем карусель
    this.isReelSpinning[reelIndex] = false;

    this.cdr.markForCheck();
  }

  getReelStyle(reelIndex: number): any {
    if (reelIndex < 0 || reelIndex >= this.slotMachineReels.length) {
      return { display: 'none' };
    }

    const reel = this.slotMachineReels[reelIndex];
    if (reel.length === 0) {
      return { display: 'none' };
    }

    const cardHeight = 200; // Высота карточки в карусели
    const cardMargin = 5; // Отступ между карточками
    const totalCardHeight = cardHeight + cardMargin * 2;

    // Вычисляем смещение: каждая карточка смещает на totalCardHeight
    // Центрируем первую карточку в окне (окно 500px, карточка 200px, центр на 250px)
    const windowCenter = 250;
    const cardCenter = cardHeight / 2;
    const initialOffset = windowCenter - cardCenter;
    const offset =
      -(this.reelPositions[reelIndex] * totalCardHeight) + initialOffset;

    const isSpinning = this.isReelSpinning[reelIndex];

    return {
      transform: `translateY(${offset}px)`,
      transition: isSpinning ? 'none' : 'transform 0.5s ease-out',
    };
  }

  getLeverStyle(): any {
    const maxRotation = 50; // Максимальный угол поворота рычага в градусах
    // Отрицательный поворот, чтобы верх тянулся вниз (нижний конец закреплен)
    const rotation = -this.leverPosition * maxRotation;

    // Рычаг поворачивается по оси X (верх тянется вниз, низ закреплен)
    // Добавляем небольшое смещение вперед для реалистичного 3D эффекта
    const forwardOffset = this.leverPosition * 35; // Смещение вперед в пикселях
    const zRotation = this.leverPosition * 2; // Небольшой поворот по Z для естественности

    return {
      transform: `rotateX(${rotation}deg) rotateZ(${zRotation}deg) translateZ(${forwardOffset}px)`,
      transition: this.isLeverPulling
        ? 'none'
        : 'transform 0.4s cubic-bezier(0.34, 1.56, 0.64, 1)',
      transformStyle: 'preserve-3d',
    };
  }

  onSlotCardClick(card: Card, reelIndex: number): void {
    // Можно кликать только на остановленные карточки
    if (this.isReelSpinning[reelIndex]) return;
    this.navigateToCard(card);
  }

  isReelStopped(reelIndex: number): boolean {
    return !this.isReelSpinning[reelIndex];
  }

  getVisibleCardForReel(reelIndex: number): Card | null {
    if (reelIndex < 0 || reelIndex >= this.slotMachineReels.length) {
      return null;
    }

    const reel = this.slotMachineReels[reelIndex];
    if (reel.length === 0) {
      return null;
    }

    const position = this.reelPositions[reelIndex] % reel.length;
    return reel[position] || null;
  }

  isCardVisible(reelIndex: number, cardIndex: number): boolean {
    if (reelIndex < 0 || reelIndex >= this.slotMachineReels.length) {
      return false;
    }

    const reel = this.slotMachineReels[reelIndex];
    if (reel.length === 0) {
      return false;
    }

    // Вычисляем видимую позицию с учетом текущей позиции карусели
    const currentPosition = this.reelPositions[reelIndex];
    const visiblePosition = currentPosition % reel.length;

    // Карточка видима, если она на текущей позиции
    return cardIndex === visiblePosition;
  }
}
