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
import { Subject, takeUntil } from 'rxjs';
import { Card, CardService } from '../../services/card.service';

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

  // Временная позиция для визуального отображения при перетаскивании
  dragPreview: { cardId: string; x: number; y: number } | null = null;

  private destroy$ = new Subject<void>();
  private isDragging = false;
  private dragOffset = { x: 0, y: 0 };
  private draggedCard: Card | null = null;
  private panOffset = { x: 0, y: 0 };
  private isPanning = false;
  private panStart = { x: 0, y: 0 };
  private isAnimating = false;
  private panHandlers: { remove: () => void } | null = null;
  private scale = 1;
  private readonly MIN_SCALE = 0.5;
  private readonly MAX_SCALE = 3;
  private readonly SCALE_STEP = 0.1;

  private readonly GRID_SIZE = 20;

  // Координаты мыши для отображения
  mouseCoordinates: { x: number; y: number } | null = null;

  // Режим таблицы внутри вида "Поле"
  isTableLayoutMode = false;
  private originalCardPositions: Map<string, { x: number; y: number }> =
    new Map();

  constructor(
    private cardService: CardService,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.cardService.cards$
      .pipe(takeUntil(this.destroy$))
      .subscribe((cards) => {
        this.cards = cards;
        this.updateFilteredCards();
      });
  }

  ngAfterViewInit(): void {
    this.setupCanvas();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private setupCanvas(): void {
    // Удаляем старые обработчики, если они есть
    if (this.panHandlers) {
      this.panHandlers.remove();
      this.panHandlers = null;
    }

    if (!this.canvasContainer || this.viewMode !== 'canvas') {
      if (this.viewMode === 'canvas') {
        setTimeout(() => {
          if (this.canvasContainer && this.viewMode === 'canvas') {
            this.setupCanvas();
          }
        }, 100);
      }
      return;
    }

    const container = this.canvasContainer.nativeElement;

    // Обработка панорамирования мышью (только при клике на фон)
    const handleMouseDown = (e: MouseEvent) => {
      if (this.viewMode !== 'canvas' || this.isAnimating) return;
      const target = e.target as HTMLElement;
      // Проверяем, что клик не на карточке, кнопке или внутри карточки
      const isOnCard =
        target.closest('.card-item') ||
        target.closest('.table-card-item') ||
        target.closest('.p-card') ||
        target.closest('button') ||
        target.closest('.p-button');

      if (e.button === 0 && !this.isDragging && !isOnCard) {
        this.isPanning = true;
        this.panStart = {
          x: e.clientX - this.panOffset.x,
          y: e.clientY - this.panOffset.y,
        };
        container.style.cursor = 'grabbing';
        // Убираем затемнение при начале панорамирования
        if (this.isDimmed) {
          this.isDimmed = false;
          this.highlightedCardId = null;
          this.cdr.detectChanges();
        }
        e.preventDefault();
      }
    };

    const handleMouseMove = (e: MouseEvent) => {
      // Обновляем координаты мыши
      this.updateMouseCoordinates(e);

      if (this.isPanning && !this.isDragging && this.viewMode === 'canvas') {
        this.panOffset.x = e.clientX - this.panStart.x;
        this.panOffset.y = e.clientY - this.panStart.y;
        this.updateCanvasTransform();
      }
    };

    const handleMouseUp = () => {
      if (this.isPanning) {
        this.isPanning = false;
        container.style.cursor = 'grab';
      }
    };

    const handleMouseLeave = () => {
      this.mouseCoordinates = null;
      this.cdr.detectChanges();
    };

    const handleWheel = (e: WheelEvent) => {
      if (this.viewMode !== 'canvas' || this.isAnimating) return;

      e.preventDefault();

      const delta = e.deltaY > 0 ? -this.SCALE_STEP : this.SCALE_STEP;
      const newScale = Math.max(
        this.MIN_SCALE,
        Math.min(this.MAX_SCALE, this.scale + delta)
      );

      if (newScale === this.scale) return;

      const rect = container.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const canvasX = (mouseX - this.panOffset.x) / this.scale;
      const canvasY = (mouseY - this.panOffset.y) / this.scale;

      this.scale = newScale;
      this.panOffset.x = mouseX - canvasX * this.scale;
      this.panOffset.y = mouseY - canvasY * this.scale;

      this.updateCanvasTransform();
    };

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

  private updateMouseCoordinates(event: MouseEvent): void {
    if (!this.canvasContainer || !this.canvas) {
      this.mouseCoordinates = null;
      this.cdr.detectChanges();
      return;
    }

    const container = this.canvasContainer.nativeElement;
    const containerRect = container.getBoundingClientRect();

    // Проверяем, находится ли мышь внутри контейнера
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

    // Вычисляем позицию мыши относительно контейнера
    const mouseX = event.clientX - containerRect.left;
    const mouseY = event.clientY - containerRect.top;

    // Координата (0,0) находится в центре экрана (panOffset)
    const canvasX = (mouseX - this.panOffset.x) / this.scale;
    const canvasY = (mouseY - this.panOffset.y) / this.scale;

    const snappedX = this.snapToGrid(canvasX);
    const snappedY = this.snapToGrid(canvasY);

    this.mouseCoordinates = { x: snappedX, y: snappedY };
    this.cdr.detectChanges();
  }

  private updateCanvasTransform(): void {
    if (this.canvas) {
      // Для обоих режимов координата (0,0) должна быть в центре экрана
      this.canvas.nativeElement.style.transform = `translate(${this.panOffset.x}px, ${this.panOffset.y}px) scale(${this.scale})`;
      this.canvas.nativeElement.style.transformOrigin = '0 0';
    }
  }

  snapToGrid(value: number): number {
    return Math.round(value / this.GRID_SIZE) * this.GRID_SIZE;
  }

  onCardMouseDown(event: MouseEvent, card: Card): void {
    // В режиме таблицы карточки нельзя перемещать
    if (
      this.viewMode !== 'canvas' ||
      this.isAnimating ||
      this.isTableLayoutMode
    )
      return;

    // Проверяем, заблокирована ли карточка
    if (card.locked) {
      return;
    }

    // Проверяем, что клик не на кнопке
    const target = event.target as HTMLElement;
    if (
      target.closest('button') ||
      target.closest('.p-button') ||
      target.closest('.card-controls')
    ) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    this.isDragging = true;
    this.draggedCard = card;
    this.isPanning = false; // Останавливаем панорамирование

    const canvasRect = this.canvas?.nativeElement.getBoundingClientRect();

    if (canvasRect) {
      // Рассчитываем позицию мыши в координатах canvas
      const mouseXInCanvas =
        (event.clientX - canvasRect.left - this.panOffset.x) / this.scale;
      const mouseYInCanvas =
        (event.clientY - canvasRect.top - this.panOffset.y) / this.scale;

      // Offset - это разница между позицией мыши и позицией карточки в координатах canvas
      this.dragOffset.x = mouseXInCanvas - card.x;
      this.dragOffset.y = mouseYInCanvas - card.y;
    }

    document.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('mouseup', this.onMouseUp);
  }

  private onMouseMove = (event: MouseEvent): void => {
    if (!this.isDragging || !this.draggedCard || !this.canvas) return;

    const canvasRect = this.canvas.nativeElement.getBoundingClientRect();

    // Рассчитываем позицию мыши в координатах canvas
    const mouseXInCanvas =
      (event.clientX - canvasRect.left - this.panOffset.x) / this.scale;
    const mouseYInCanvas =
      (event.clientY - canvasRect.top - this.panOffset.y) / this.scale;

    // Новая позиция карточки = позиция мыши - offset
    const newX = mouseXInCanvas - this.dragOffset.x;
    const newY = mouseYInCanvas - this.dragOffset.y;

    const snappedX = this.snapToGrid(newX);
    const snappedY = this.snapToGrid(newY);

    // Обновляем визуальную позицию в реальном времени
    this.dragPreview = {
      cardId: this.draggedCard.id,
      x: snappedX,
      y: snappedY,
    };
    this.cdr.detectChanges();

    // Обновляем позицию в сервисе
    this.cardService.updateCardPosition(
      this.draggedCard.id,
      snappedX,
      snappedY
    );
  };

  private onMouseUp = (): void => {
    if (this.isDragging) {
      this.isDragging = false;
      this.draggedCard = null;
      this.dragPreview = null;
      this.cdr.detectChanges();
      document.removeEventListener('mousemove', this.onMouseMove);
      document.removeEventListener('mouseup', this.onMouseUp);
    }
  };

  setViewMode(mode: ViewMode): void {
    const previousMode = this.viewMode;
    this.viewMode = mode;

    if (mode === 'list') {
      // Центрируем и сбрасываем панорамирование и масштаб для списка
      this.panOffset = { x: 0, y: 0 };
      this.scale = 1;
      this.updateCanvasTransform();
      this.isPanning = false;
      this.mouseCoordinates = null;
      this.isTableLayoutMode = false;
    } else if (mode === 'table') {
      // Включаем режим таблицы внутри canvas (не переключаем viewMode)
      if (this.viewMode !== 'canvas') {
        this.viewMode = 'canvas';
      }
      if (!this.isTableLayoutMode) {
        this.arrangeCardsInTable();
      }
    } else if (mode === 'canvas') {
      // Выключаем режим таблицы и возвращаем карточки на исходные позиции
      if (this.isTableLayoutMode) {
        this.restoreOriginalCardPositions();
      }

      if (previousMode !== 'canvas') {
        const container = this.canvasContainer?.nativeElement;
        if (container) {
          const containerRect = container.getBoundingClientRect();
          this.panOffset = {
            x: containerRect.width / 2,
            y: containerRect.height / 2,
          };
        } else {
          this.panOffset = { x: 0, y: 0 };
        }
        this.scale = 1;
      }
      this.updateCanvasTransform();
      setTimeout(() => {
        this.setupCanvas();
        this.updateCanvasTransform();
      }, 0);
    }

    // Обновляем координаты мыши при смене режима
    if (mode !== 'canvas') {
      this.mouseCoordinates = null;
    }
  }

  private arrangeCardsInTable(): void {
    // Сохраняем исходные позиции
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

    // Если поле поиска пустое, убираем подсветку
    if (!this.searchQuery.trim()) {
      this.highlightedCardId = null;
      this.isDimmed = false;
      this.cdr.detectChanges();
      return;
    }

    // Если мы в режиме canvas, выполняем поиск и центрирование
    if (this.viewMode === 'canvas') {
      this.onSearch();
    }
  }

  onSearch(): void {
    if (!this.searchQuery.trim()) {
      // Очищаем подсветку при очистке поиска
      this.highlightedCardId = null;
      this.isDimmed = false;
      this.cdr.detectChanges();
      return;
    }

    const card = this.cardService.findCardByTitle(this.searchQuery);
    if (card && this.viewMode === 'canvas') {
      // Устанавливаем подсветку найденной карточки
      this.highlightedCardId = card.id;
      this.isDimmed = true;
      this.cdr.detectChanges();

      // Перемещаем поле к карточке (центрируем карточку)
      const container = this.canvasContainer?.nativeElement;
      if (container && this.canvas) {
        const containerRect = container.getBoundingClientRect();
        const centerX = containerRect.width / 2;
        const centerY = containerRect.height / 2;

        // Центрируем карточку в видимой области с плавной анимацией
        // Координата 0,0 должна быть в центре экрана, поэтому panOffset = center - cardPosition
        const targetX = centerX - card.x * this.scale;
        const targetY = centerY - card.y * this.scale;

        // Плавная анимация перемещения
        const startX = this.panOffset.x;
        const startY = this.panOffset.y;
        const duration = 500; // мс
        const startTime = Date.now();

        this.isAnimating = true;

        const animate = () => {
          const elapsed = Date.now() - startTime;
          const progress = Math.min(elapsed / duration, 1);
          const ease = 1 - Math.pow(1 - progress, 3); // easing функция

          this.panOffset.x = startX + (targetX - startX) * ease;
          this.panOffset.y = startY + (targetY - startY) * ease;
          this.updateCanvasTransform();

          if (progress < 1) {
            requestAnimationFrame(animate);
          } else {
            this.isAnimating = false;
          }
        };

        animate();
      }
    } else {
      // Если карточка не найдена, убираем подсветку
      this.highlightedCardId = null;
      this.isDimmed = false;
      this.cdr.detectChanges();
    }
  }

  navigateToCard(card: Card): void {
    if (card.route) {
      this.router.navigate([card.route]);
    } else {
      // Если маршрут не указан, используем id карточки
      this.router.navigate(['/card', card.id]);
    }
  }

  getCardStyle(card: Card): any {
    if (this.viewMode === 'canvas') {
      const isHighlighted = this.highlightedCardId === card.id;
      const isDimmed = this.isDimmed && !isHighlighted;

      // Если карточка перетаскивается, используем визуальную позицию
      if (this.dragPreview && this.dragPreview.cardId === card.id) {
        return {
          position: 'absolute',
          left: `${this.dragPreview.x}px`,
          top: `${this.dragPreview.y}px`,
          cursor: card.locked ? 'not-allowed' : 'move',
          opacity: 0.8,
          zIndex: 1000,
          transition: 'none',
        };
      }

      // Если включен режим таблицы, используем позиции таблицы
      let cardX = card.x;
      let cardY = card.y;

      if (this.isTableLayoutMode) {
        const cardsToArrange =
          this.filteredCards.length > 0 ? this.filteredCards : this.cards;
        const cardIndex = cardsToArrange.findIndex((c) => c.id === card.id);
        if (cardIndex !== -1) {
          const tablePosition = this.getTableCardPosition(
            cardIndex,
            cardsToArrange.length
          );
          cardX = tablePosition.x;
          cardY = tablePosition.y;
        }
      }

      return {
        position: 'absolute',
        left: `${cardX}px`,
        top: `${cardY}px`,
        cursor: this.isTableLayoutMode || card.locked ? 'default' : 'move',
        opacity: isDimmed ? 0.3 : 1,
        transition: this.isDragging
          ? 'none'
          : 'left 0.5s cubic-bezier(0.4, 0, 0.2, 1), top 0.5s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s',
        zIndex: isHighlighted ? 100 : 10,
      };
    }
    return {};
  }

  getTableCardStyle(card: Card, index: number, totalCards: number): any {
    const position = this.getTableCardPosition(index, totalCards);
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

  getTableCardPosition(
    index: number,
    totalCards: number
  ): { x: number; y: number } {
    const cardWidth = 200;
    const cardHeight = 180;
    const gap = 20;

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

  toggleCardLock(card: Card, event: Event): void {
    event.stopPropagation();
    const updatedCard = { ...card, locked: !card.locked };
    this.cardService.updateCard(updatedCard);
  }

  onColorChange(card: Card, event: any): void {
    if (event && event.originalEvent) {
      event.originalEvent.stopPropagation();
    }

    // Обрабатываем разные форматы события colorpicker
    let color: string;
    if (typeof event === 'string') {
      // Если это строка (из ngModelChange)
      color = event;
    } else if (event && typeof event === 'object') {
      // Если это объект события
      if (event.value) {
        color = event.value;
      } else if (event.hex) {
        color = event.hex;
      } else if (event.rgb) {
        // Конвертируем RGB в hex
        const r = event.rgb.r.toString(16).padStart(2, '0');
        const g = event.rgb.g.toString(16).padStart(2, '0');
        const b = event.rgb.b.toString(16).padStart(2, '0');
        color = `#${r}${g}${b}`;
      } else {
        color = card.color || '#ffffff';
      }
    } else {
      color = card.color || '#ffffff';
    }

    // Обновляем карточку
    const updatedCard = { ...card, color: color };
    this.cardService.updateCard(updatedCard);

    // Обновляем локальный массив карточек
    this.cards = this.cards.map((c) => (c.id === card.id ? updatedCard : c));
    this.updateFilteredCards();
    this.cdr.detectChanges();
  }

  // Вычисляет контрастный цвет текста на основе цвета фона
  getContrastTextColor(backgroundColor: string): string {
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

  getCardTextColor(card: Card): string {
    const bgColor = this.getCardBackgroundColor(card);
    return this.getContrastTextColor(bgColor);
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
