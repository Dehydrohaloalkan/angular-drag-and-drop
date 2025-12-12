import { Routes } from '@angular/router';
import { MainViewComponent } from './components/main-view/main-view.component';

export const routes: Routes = [
  {
    path: '',
    component: MainViewComponent
  },
  {
    path: 'project-a',
    loadComponent: () => import('./components/card-detail/card-detail.component').then(m => m.CardDetailComponent),
    data: { title: 'Проект А' }
  },
  {
    path: 'project-b',
    loadComponent: () => import('./components/card-detail/card-detail.component').then(m => m.CardDetailComponent),
    data: { title: 'Проект Б' }
  },
  {
    path: 'project-c',
    loadComponent: () => import('./components/card-detail/card-detail.component').then(m => m.CardDetailComponent),
    data: { title: 'Проект В' }
  },
  {
    path: 'project-d',
    loadComponent: () => import('./components/card-detail/card-detail.component').then(m => m.CardDetailComponent),
    data: { title: 'Проект Г' }
  },
  {
    path: 'project-e',
    loadComponent: () => import('./components/card-detail/card-detail.component').then(m => m.CardDetailComponent),
    data: { title: 'Проект Д' }
  },
  {
    path: 'card/:id',
    loadComponent: () => import('./components/card-detail/card-detail.component').then(m => m.CardDetailComponent)
  }
];
