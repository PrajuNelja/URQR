export interface Category {
  id: string;
  name: string;
  count: number;
}

export interface MenuItem {
  id: string;
  name: string;
  category: string;
  price: number;
  inStock: boolean;
}