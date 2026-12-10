export interface Asesor {
  id: string;
  code: string;
  full_name: string;
  whatsapp_e164: string;
  email: string;
  commission_rate: number;
  is_active: boolean;
}

export interface Metricas {
  pedidos: number;
  confirmados: number;
  brutoCents: number;
  comisionCents: number;
}
