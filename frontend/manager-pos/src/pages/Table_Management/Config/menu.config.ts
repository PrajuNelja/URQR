import type { Category, MenuItem } from "../Types/menu.types";

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'all', name: 'All', count: 9 },
  { id: 'starters', name: 'Starters', count: 0 },
  { id: 'main', name: 'Main Course', count: 4 },
  { id: 'desserts', name: 'Desserts', count: 1 },
  { id: 'drinks', name: 'Drinks', count: 2 },
  { id: 'soups', name: 'Soups', count: 1 },
  { id: 'salads', name: 'Salads', count: 1 },
];

export const INITIAL_ITEMS: MenuItem[] = [
  { id: '1', name: 'Truffle Mushroom Soup', category: 'Soups', price: 12.00, inStock: true },
  { id: '2', name: 'Classic Caesar Salad', category: 'Salads', price: 14.00, inStock: true },
  { id: '3', name: 'Grilled Salmon Steak', category: 'Main Course', price: 24.50, inStock: true },
  { id: '4', name: 'Wagyu Ribeye', category: 'Main Course', price: 48.00, inStock: true },
  { id: '5', name: 'Lobster Linguine', category: 'Main Course', price: 36.00, inStock: true },
  { id: '6', name: 'Ribeye Beef Burger', category: 'Main Course', price: 18.50, inStock: false },
  { id: '7', name: 'Belgian Chocolate Lava Cake', category: 'Desserts', price: 11.00, inStock: false },
  { id: '8', name: 'Artisanal Espresso', category: 'Drinks', price: 5.00, inStock: true },
  { id: '9', name: 'Fresh Lime Soda', category: 'Drinks', price: 6.00, inStock: true },
];