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
  providedIn: 'root'
})
export class CardService {
  private cardsSubject = new BehaviorSubject<Card[]>([]);
  public cards$: Observable<Card[]> = this.cardsSubject.asObservable();

  private readonly STORAGE_KEY = 'cards_positions';

  constructor() {
    this.loadCards();
  }

  private loadCards(): void {
    const saved = localStorage.getItem(this.STORAGE_KEY);
    const allCards = this.getAllCards();
    const allCardsMap = new Map(allCards.map(c => [c.id, c]));
    
    if (saved) {
      try {
        const cards = JSON.parse(saved);
        // Обновляем названия существующих карточек и добавляем недостающие
        const updatedCards = cards.map((savedCard: Card) => {
          const newCard = allCardsMap.get(savedCard.id);
          if (newCard) {
            // Сохраняем позицию, цвет и блокировку из сохраненных данных, но обновляем название
            return { 
              ...newCard, 
              x: savedCard.x, 
              y: savedCard.y,
              color: savedCard.color,
              locked: savedCard.locked
            };
          }
          return savedCard;
        });
        
        // Добавляем недостающие карточки
        const savedCardIds = new Set(cards.map((c: Card) => c.id));
        const missingCards = allCards.filter(c => !savedCardIds.has(c.id));
        
        if (missingCards.length > 0 || updatedCards.some((c: Card, i: number) => c.title !== cards[i]?.title)) {
          // Если есть новые карточки или изменились названия, обновляем
          const finalCards = [...updatedCards, ...missingCards];
          this.cardsSubject.next(finalCards);
          this.saveCards();
        } else {
          this.cardsSubject.next(updatedCards);
        }
        return;
      } catch (e) {
        console.error('Error loading cards from localStorage', e);
      }
    }
    
    // Заглушка - начальные карточки
    this.cardsSubject.next(allCards);
    this.saveCards();
  }

  private getAllCards(): Card[] {
    // Карточки располагаются рядом с координатами 0,0
    // Ширина карточки ~200px, отступ между карточками ~20px
    const cardWidth = 200;
    const gap = 20;
    const startX = -((cardWidth + gap) * 2); // Начинаем слева от 0
    const startY = -((180 + gap) * 2); // Начинаем сверху от 0
    
    return [
      { id: '1', title: 'Москва', x: startX, y: startY, route: '/project-a' },
      { id: '2', title: 'Санкт-Петербург', x: startX + cardWidth + gap, y: startY, route: '/project-b' },
      { id: '3', title: 'Новосибирск', x: startX + (cardWidth + gap) * 2, y: startY, route: '/project-c' },
      { id: '4', title: 'Екатеринбург', x: startX, y: startY + 180 + gap, route: '/project-d' },
      { id: '5', title: 'Казань', x: startX + cardWidth + gap, y: startY + 180 + gap, route: '/project-e' },
      { id: '6', title: 'Нижний Новгород', x: startX + (cardWidth + gap) * 2, y: startY + 180 + gap, route: '/card/6' },
      { id: '7', title: 'Челябинск', x: startX, y: startY + (180 + gap) * 2, route: '/card/7' },
      { id: '8', title: 'Самара', x: startX + cardWidth + gap, y: startY + (180 + gap) * 2, route: '/card/8' },
      { id: '9', title: 'Омск', x: startX + (cardWidth + gap) * 2, y: startY + (180 + gap) * 2, route: '/card/9' },
      { id: '10', title: 'Ростов-на-Дону', x: startX, y: startY + (180 + gap) * 3, route: '/card/10' },
      { id: '11', title: 'Уфа', x: startX + cardWidth + gap, y: startY + (180 + gap) * 3, route: '/card/11' },
      { id: '12', title: 'Красноярск', x: startX + (cardWidth + gap) * 2, y: startY + (180 + gap) * 3, route: '/card/12' },
      { id: '13', title: 'Воронеж', x: startX, y: startY + (180 + gap) * 4, route: '/card/13' },
      { id: '14', title: 'Пермь', x: startX + cardWidth + gap, y: startY + (180 + gap) * 4, route: '/card/14' },
      { id: '15', title: 'Волгоград', x: startX + (cardWidth + gap) * 2, y: startY + (180 + gap) * 4, route: '/card/15' },
    ];
  }

  getCards(): Card[] {
    return this.cardsSubject.value;
  }

  updateCardPosition(id: string, x: number, y: number): void {
    const cards = this.cardsSubject.value.map(card => 
      card.id === id ? { ...card, x, y } : card
    );
    this.cardsSubject.next(cards);
    this.saveCards();
  }

  updateCards(cards: Card[]): void {
    this.cardsSubject.next(cards);
    this.saveCards();
  }

  updateCard(updatedCard: Card): void {
    const cards = this.cardsSubject.value.map(card => 
      card.id === updatedCard.id ? updatedCard : card
    );
    this.cardsSubject.next(cards);
    this.saveCards();
  }

  private saveCards(): void {
    localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.cardsSubject.value));
  }

  findCardByTitle(title: string): Card | undefined {
    return this.cardsSubject.value.find(card => 
      card.title.toLowerCase().includes(title.toLowerCase())
    );
  }
}

