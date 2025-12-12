import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

export interface Card {
  id: string;
  title: string;
  x: number;
  y: number;
  route?: string; // Путь для навигации
  locked?: boolean; // Заблокирована ли карточка для перемещения
  color?: string; // Цвет карточки
}

@Injectable({
  providedIn: 'root',
})
export class CardService {
  private cardsSubject = new BehaviorSubject<Card[]>([]);
  public cards$: Observable<Card[]> = this.cardsSubject.asObservable();

  private readonly STORAGE_KEY = 'cards_positions';
  private saveTimeout: ReturnType<typeof setTimeout> | null = null;
  private readonly SAVE_DEBOUNCE_MS = 300;

  constructor() {
    this.loadCards();
  }

  private loadCards(): void {
    const saved = localStorage.getItem(this.STORAGE_KEY);
    const allCards = this.getAllCards();

    if (!saved) {
      this.cardsSubject.next(allCards);
      this.saveCards();
      return;
    }

    try {
      const savedCards: Card[] = JSON.parse(saved);
      const allCardsMap = new Map(allCards.map((c) => [c.id, c]));
      const savedCardIds = new Set(savedCards.map((c: Card) => c.id));

      // Объединяем сохраненные карточки с новыми, сохраняя позиции и настройки
      const mergedCards = savedCards.map((savedCard: Card) => {
        const newCard = allCardsMap.get(savedCard.id);
        return newCard
          ? {
              ...newCard,
              x: savedCard.x,
              y: savedCard.y,
              color: savedCard.color,
              locked: savedCard.locked,
            }
          : savedCard;
      });

      // Добавляем недостающие карточки
      const missingCards = allCards.filter((c) => !savedCardIds.has(c.id));
      const finalCards = [...mergedCards, ...missingCards];

      // Проверяем, нужно ли обновление (новые карточки или изменились названия)
      const needsUpdate =
        missingCards.length > 0 ||
        mergedCards.some(
          (c: Card, i: number) => c.title !== savedCards[i]?.title
        );

      this.cardsSubject.next(finalCards);
      if (needsUpdate) {
        this.saveCards();
      }
    } catch (e) {
      console.error('Error loading cards from localStorage', e);
      this.cardsSubject.next(allCards);
      this.saveCards();
    }
  }

  private getAllCards(): Card[] {
    // Используем константы из canvas.constants
    const cardWidth = 200; // CARD_CONSTANTS.WIDTH
    const cardHeight = 180; // CARD_CONSTANTS.HEIGHT
    const gap = 20; // CARD_CONSTANTS.GAP
    const startX = -((cardWidth + gap) * 2); // Начинаем слева от 0
    const startY = -((cardHeight + gap) * 2); // Начинаем сверху от 0

    return [
      { id: '1', title: 'Москва', x: startX, y: startY, route: '/project-a' },
      {
        id: '2',
        title: 'Санкт-Петербург',
        x: startX + cardWidth + gap,
        y: startY,
        route: '/project-b',
      },
      {
        id: '3',
        title: 'Новосибирск',
        x: startX + (cardWidth + gap) * 2,
        y: startY,
        route: '/project-c',
      },
      {
        id: '4',
        title: 'Екатеринбург',
        x: startX,
        y: startY + cardHeight + gap,
        route: '/project-d',
      },
      {
        id: '5',
        title: 'Казань',
        x: startX + cardWidth + gap,
        y: startY + cardHeight + gap,
        route: '/project-e',
      },
      {
        id: '6',
        title: 'Нижний Новгород',
        x: startX + (cardWidth + gap) * 2,
        y: startY + cardHeight + gap,
        route: '/card/6',
      },
      {
        id: '7',
        title: 'Челябинск',
        x: startX,
        y: startY + (cardHeight + gap) * 2,
        route: '/card/7',
      },
      {
        id: '8',
        title: 'Самара',
        x: startX + cardWidth + gap,
        y: startY + (cardHeight + gap) * 2,
        route: '/card/8',
      },
      {
        id: '9',
        title: 'Омск',
        x: startX + (cardWidth + gap) * 2,
        y: startY + (cardHeight + gap) * 2,
        route: '/card/9',
      },
      {
        id: '10',
        title: 'Ростов-на-Дону',
        x: startX,
        y: startY + (cardHeight + gap) * 3,
        route: '/card/10',
      },
      {
        id: '11',
        title: 'Уфа',
        x: startX + cardWidth + gap,
        y: startY + (cardHeight + gap) * 3,
        route: '/card/11',
      },
      {
        id: '12',
        title: 'Красноярск',
        x: startX + (cardWidth + gap) * 2,
        y: startY + (cardHeight + gap) * 3,
        route: '/card/12',
      },
      {
        id: '13',
        title: 'Воронеж',
        x: startX,
        y: startY + (cardHeight + gap) * 4,
        route: '/card/13',
      },
      {
        id: '14',
        title: 'Пермь',
        x: startX + cardWidth + gap,
        y: startY + (cardHeight + gap) * 4,
        route: '/card/14',
      },
      {
        id: '15',
        title: 'Волгоград',
        x: startX + (cardWidth + gap) * 2,
        y: startY + (cardHeight + gap) * 4,
        route: '/card/15',
      },
    ];
  }

  getCards(): Card[] {
    return this.cardsSubject.value;
  }

  updateCardPosition(id: string, x: number, y: number): void {
    const cards = this.cardsSubject.value.map((card) =>
      card.id === id ? { ...card, x, y } : card
    );
    this.cardsSubject.next(cards);
    this.debouncedSave();
  }

  updateCards(cards: Card[]): void {
    this.cardsSubject.next(cards);
    this.debouncedSave();
  }

  updateCard(updatedCard: Card): void {
    const cards = this.cardsSubject.value.map((card) =>
      card.id === updatedCard.id ? updatedCard : card
    );
    this.cardsSubject.next(cards);
    this.debouncedSave();
  }

  private debouncedSave(): void {
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
    }
    this.saveTimeout = setTimeout(() => {
      this.saveCards();
      this.saveTimeout = null;
    }, this.SAVE_DEBOUNCE_MS);
  }

  private saveCards(): void {
    try {
      localStorage.setItem(
        this.STORAGE_KEY,
        JSON.stringify(this.cardsSubject.value)
      );
    } catch (e) {
      console.error('Error saving cards to localStorage', e);
    }
  }

  findCardByTitle(title: string): Card | undefined {
    return this.cardsSubject.value.find((card) =>
      card.title.toLowerCase().includes(title.toLowerCase())
    );
  }
}
