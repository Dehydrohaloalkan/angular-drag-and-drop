import { Component, OnInit } from '@angular/core';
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
export class CardDetailComponent implements OnInit {
  cardTitle: string = '';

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
  }

  goBack(): void {
    this.router.navigate(['/']);
  }
}

