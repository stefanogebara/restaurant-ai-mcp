/**
 * Onboarding Types
 */

import type { ProfileQuestionnaireData } from './profile.types';
import type { Preset } from '../lib/personaProposta';

export interface ServicePeriod {
  open: string;
  close: string;
}

export interface BusinessHours {
  day: string;
  is_open: boolean;
  open_time: string;
  close_time: string;
  // Optional: For restaurants with breaks (e.g., lunch 12-15:30, dinner 19-23)
  periods?: ServicePeriod[];
}

export type TableShape = 'round' | 'square';

export interface TableConfiguration {
  capacity: number;
  count: number;
  shape: TableShape;
  is_fixed_seating: boolean;  // For booths/sofas
  is_joinable: boolean;       // Can be combined with other tables
}

export interface RestaurantArea {
  name: string;
  is_active: boolean;
  tables: TableConfiguration[];
}

export interface TeamMember {
  email: string;
  role: 'Owner' | 'Manager' | 'Host';
  status: 'pending' | 'active';
}

export interface OnboardingData {
  customer_email: string;
  restaurant_id: string;
  plan?: string;  // Subscription plan (Basic, Professional, Enterprise)
  // Step 1: Welcome & Restaurant Info
  restaurant_name: string;
  restaurant_type: string;
  city: string;
  country: string;
  country_code?: string; // ISO country code (e.g., 'ES', 'US', 'FR')
  language?: string;
  // Step 1.5: Restaurant Profile (Optional)
  profile_data?: ProfileQuestionnaireData;
  /**
   * Tags de ambiente vindas do Google (insights.vibe_tags do scrape). Não é
   * campo do formulário — atravessam o prefill só para a folha poder SUGERIR
   * uma voz. Sem elas a folha mostra as quatro em pé de igualdade, que é o
   * comportamento honesto quando não há base para sugerir.
   */
  vibe_tags?: string[];
  // Step 1.5b: Restaurant Learning (AI)
  restaurant_learning?: {
    session_id?: string;
    restaurant_profile?: Record<string, unknown>;
    skipped?: boolean;
  };
  /**
   * Dados fiscais vindos do índice da Receita (enricher de CNPJ, item 5 do
   * plano zero-toque). Preenchidos por confirmação do dono, nunca automático:
   * casar CNPJ errado poria dado fiscal de outra empresa no cadastro.
   * `socio_confirmado` é quem o dono disse ser — a prova, sem documento, de
   * que quem cadastra é dono de verdade.
   */
  cnpj?: string;
  razao_social?: string;
  socio_confirmado?: string;
  // Step 2: Contact & Business Hours
  phone_number: string;
  email: string;
  website?: string;
  /**
   * Link do cardápio informado pelo dono. Vale sozinho, sem site: muito
   * restaurante só tem um PDF no Drive. É o que permite a IA responder
   * perguntas de preço.
   */
  menu_url?: string;
  business_hours: BusinessHours[];
  average_dining_duration: number;
  // Step 2.5: Voice Selection
  voz_preset?: Preset;
  selected_voice_id?: string;
  selected_voice_language?: string;  // Language code from selected voice (e.g., 'es', 'fr', 'en')
  // Step 3: Table Configuration
  areas: RestaurantArea[];
  // Step 4: Reservation Settings
  advance_booking_days: number;
  buffer_time: number;
  cancellation_policy: string;
  special_notes?: string;
  // Step 5: Team Setup
  team_members: TeamMember[];
}

export interface OnboardingStepProps {
  data: OnboardingData;
  updateData: (updates: Partial<OnboardingData>) => void;
  onNext?: () => void;
  onBack?: () => void;
  onComplete?: () => void;
  isSubmitting?: boolean;
  /** A test becomes the restaurant: its booking rules, site and menu stay, so they are not asked here. */
  keepsTest?: boolean;
}
