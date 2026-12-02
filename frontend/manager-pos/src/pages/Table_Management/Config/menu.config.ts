import type { Category, MenuItem } from "../Types/menu.types";

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'all', name: 'All', count: 23 },
  { id: 'starters', name: 'Starters', count: 4 },
  { id: 'main', name: 'Main Course', count: 9 },
  { id: 'desserts', name: 'Desserts', count: 4 },
  { id: 'drinks', name: 'Drinks', count: 2 },
  { id: 'soups', name: 'Soups', count: 2 },
  { id: 'salads', name: 'Salads', count: 2 },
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
  { id: '10', name: 'Crispy Paneer Tikka', category: 'Starters', price: 14.50, inStock: true },
  { id: '11', name: 'Tandoori Chicken Skewers', category: 'Starters', price: 16.00, inStock: true },
  { id: '12', name: 'Garlic Butter Prawns', category: 'Starters', price: 19.00, inStock: true },
  { id: '13', name: 'Jain Raw Banana Cutlet', category: 'Starters', price: 11.50, inStock: true },
  { id: '14', name: 'Mediterranean Chickpea Vegan Bowl', category: 'Salads', price: 13.50, inStock: true },
  { id: '15', name: 'Jain Sweet Corn Soup', category: 'Soups', price: 10.50, inStock: true },
  { id: '16', name: 'Palak Paneer & Jeera Rice', category: 'Main Course', price: 17.00, inStock: true },
  { id: '17', name: 'Butter Chicken Masala', category: 'Main Course', price: 19.50, inStock: true },
  { id: '18', name: 'Spanish Herb Omelette', category: 'Main Course', price: 14.00, inStock: true },
  { id: '19', name: 'Jain Dal Fry & Steamed Rice', category: 'Main Course', price: 15.00, inStock: true },
  { id: '20', name: 'Vegan Coconut Vegetable Curry', category: 'Main Course', price: 16.50, inStock: true },
  { id: '21', name: 'Eggless Mango Panna Cotta', category: 'Desserts', price: 9.50, inStock: true },
  { id: '22', name: 'Coconut Chia Vegan Pudding', category: 'Desserts', price: 10.00, inStock: true },
  { id: '23', name: 'Caramel Custard Tart', category: 'Desserts', price: 10.50, inStock: false },
];