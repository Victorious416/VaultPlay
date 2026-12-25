export interface OverlayBackState {
  hasOpenQuickMenu: boolean;
  onboardingStep: 'storage' | 'igdb' | null;
  settingsModalOpen: boolean;
  addModalOpen: boolean;
  mobileDrawerOpen: boolean;
  mobileDrawerMode: 'preview' | 'edit';
  mobilePreviewReturnToEdit: boolean;
}

export type BackNavigationAction =
  | 'close_quick_menu'
  | 'block_storage_onboarding'
  | 'close_igdb_onboarding'
  | 'close_settings'
  | 'close_add_game'
  | 'return_preview_to_edit'
  | 'close_mobile_drawer'
  | 'exit_app';

/**
 * Resolves the top-most open overlay action for an Android hardware/gesture back press
 * or browser popstate event. Only returns 'exit_app' when no modal or menu is open.
 */
export function resolveBackNavigationAction(
  state: OverlayBackState
): BackNavigationAction {
  if (state.hasOpenQuickMenu) {
    return 'close_quick_menu';
  }
  if (state.onboardingStep === 'storage') {
    return 'block_storage_onboarding';
  }
  if (state.onboardingStep === 'igdb') {
    return 'close_igdb_onboarding';
  }
  if (state.settingsModalOpen) {
    return 'close_settings';
  }
  if (state.addModalOpen) {
    return 'close_add_game';
  }
  if (state.mobileDrawerOpen) {
    if (state.mobileDrawerMode === 'preview' && state.mobilePreviewReturnToEdit) {
      return 'return_preview_to_edit';
    }
    return 'close_mobile_drawer';
  }
  return 'exit_app';
}
