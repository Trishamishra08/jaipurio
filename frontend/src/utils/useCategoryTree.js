import { useEffect, useState } from 'react';
import api from './api';
import { readStored, writeStored } from './storedCache';

// One shared request for every component that needs the category tree (home
// chips, category rails, shop filters, product page). Each row is a category
// that has at least one live product, in depth-first order:
// { id, name, slug, parent, level, count, isFeatured, image }
let cache = null; // this page load's answer from the server
let inflight = null;
// Last visit's answer: shown at once on a refresh, replaced when the server answers.
const storedRows = readStored('categories');
const stored = Array.isArray(storedRows) && storedRows.length ? storedRows : null;

const loadCategories = () => {
  if (cache) return Promise.resolve(cache);
  if (!inflight) {
    inflight = api
      .get('/products/categories')
      .then((res) => {
        cache = res.data?.data || [];
        if (cache.length) writeStored('categories', cache);
        return cache;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
};

export const useCategoryTree = () => {
  const [categories, setCategories] = useState(cache || stored || []);
  const [loading, setLoading] = useState(!cache && !stored);

  useEffect(() => {
    let mounted = true;
    loadCategories()
      .then((rows) => mounted && setCategories(rows))
      .catch((err) => console.warn('Failed to load categories:', err.message))
      .finally(() => mounted && setLoading(false));
    return () => {
      mounted = false;
    };
  }, []);

  return { categories, loading };
};
