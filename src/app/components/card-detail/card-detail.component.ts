import { Component, OnInit, OnDestroy, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';

@Component({
  selector: 'app-card-detail',
  standalone: true,
  imports: [
    CommonModule,
    ButtonModule,
    CardModule
  ],
  template: `
    <div class="card-detail-container">
      <p-card [header]="cardTitle || 'Детали карточки'">
        <p>Это страница деталей карточки.</p>
        <p-button 
          label="Назад" 
          icon="pi pi-arrow-left"
          (onClick)="goBack()"
        ></p-button>
      </p-card>
    </div>
  `,
  styles: [`
    .card-detail-container {
      padding: 2rem;
      max-width: 800px;
      margin: 0 auto;
    }
  `]
})
export class CardDetailComponent implements OnInit, OnDestroy {
  cardTitle: string = '';
  private ctrlFHandler: ((event: KeyboardEvent) => void) | null = null;

  constructor(
    private route: ActivatedRoute,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.route.data.subscribe(data => {
      this.cardTitle = data['title'] || '';
    });
    
    this.route.params.subscribe(params => {
      if (params['id'] && !this.cardTitle) {
        this.cardTitle = `Карточка ${params['id']}`;
      }
    });

    // Отключаем поиск (Ctrl+F) на странице деталей
    this.ctrlFHandler = (event: KeyboardEvent) => {
      const isCtrlF =
        (event.ctrlKey || event.metaKey) &&
        (event.key === 'f' || event.key === 'F' || event.keyCode === 70);

      if (isCtrlF) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        event.cancelBubble = true;
      }
    };

    // Добавляем обработчик для блокировки Ctrl+F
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

  ngOnDestroy(): void {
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
  }

  goBack(): void {
    this.router.navigate(['/']);
  }
}

