// The viewer's one store (zustand), composed from slices by concern (WI-0039, design review finding 13).
import { create } from 'zustand';
import type { State } from './state';
import { navigationSlice } from './navigation';
import { reviewSlice } from './review';
import { feedbackSlice } from './feedback';
import { draftsSlice } from './drafts';

export const useStore = create<State>()((set, get) => ({
  ...navigationSlice(set, get),
  ...reviewSlice(set, get),
  ...feedbackSlice(set, get),
  ...draftsSlice(set, get),
}));

export * from './state';
export * from './selectors';
