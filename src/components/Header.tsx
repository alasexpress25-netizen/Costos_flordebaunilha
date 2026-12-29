import { ChevronDown, Menu, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { LanguageSwitcher, useI18n } from '../lib/i18n';
import type { ActiveRoute } from '../types';

interface HeaderProps {
  activeRoute: ActiveRoute;
  onNavigate: (route: ActiveRoute) => void;
  onNewRecipe: () => void;
  showOrders?: boolean;
}

export function Header({ activeRoute, onNavigate, onNewRecipe, showOrders = false }: HeaderProps) {
  const { t } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const managementItems: { id: ActiveRoute; label: string }[] = [
    { id: 'customers', label: t('Clientes', 'Clientes') },
    { id: 'agenda', label: t('Agenda', 'Agenda') },
    { id: 'finance', label: t('Financeiro', 'Finanzas') },
    { id: 'labels', label: t('Etiquetas', 'Etiquetas') },
    { id: 'settings', label: t('Configurações', 'Configuración') },
  ];

  const primaryItems: { id: ActiveRoute; label: string }[] = showOrders
    ? [
        { id: 'dashboard', label: t('Painel', 'Panel') },
        { id: 'recipes', label: t('Receitas', 'Recetas') },
        { id: 'ingredients', label: t('Ingredientes', 'Ingredientes') },
        { id: 'stock', label: t('Estoque', 'Stock') },
        { id: 'orders', label: t('Pedidos', 'Pedidos') },
      ]
    : [
        { id: 'dashboard', label: t('Painel', 'Panel') },
        { id: 'recipes', label: t('Receitas', 'Recetas') },
        { id: 'ingredients', label: t('Ingredientes', 'Ingredientes') },
        { id: 'settings', label: t('Configurações', 'Configuración') },
      ];

  const mobileItems: { id: ActiveRoute; label: string }[] = showOrders
    ? [...primaryItems, ...managementItems]
    : primaryItems;

  const isNavActive = (id: ActiveRoute) => {
    if (activeRoute === 'editor' || activeRoute === 'sheet' || activeRoute === 'produce') {
      return id === 'recipes';
    }
    return activeRoute === id;
  };

  const isManagementActive = managementItems.some((m) => m.id === activeRoute);
  const activeManagementLabel = managementItems.find((m) => m.id === activeRoute)?.label;

  return (
    <header className="no-print sticky top-0 z-30 bg-[#FAF9F7]/95 backdrop-blur-sm border-b border-[#E6E2DB]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 md:gap-6">
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={() => {
            onNavigate('dashboard');
            setMobileOpen(false);
            setMenuOpen(false);
          }}
          className="font-display text-lg sm:text-[22px] font-semibold tracking-tight text-[#1F1B18] whitespace-nowrap shrink-0 hover:text-[#5C2A35] transition-colors cursor-pointer"
        >
          Flor de Baunilha
        </button>

        {/* Zone 2: Primary navigation links (desktop) */}
        <nav
          className="hidden md:flex items-center gap-5 lg:gap-6"
          aria-label={t('Navegação principal', 'Navegación principal')}
        >
          {primaryItems.map((item) => {
            const active = isNavActive(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  setMenuOpen(false);
                }}
                className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active ? 'text-[#5C2A35]' : 'text-[#6B645C] hover:text-[#1F1B18]'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute left-0 right-0 -bottom-[21px] h-[2px] bg-[#5C2A35]" />
                )}
              </button>
            );
          })}

          {showOrders && (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-expanded={menuOpen}
                className={`relative inline-flex items-center gap-1 py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isManagementActive ? 'text-[#5C2A35]' : 'text-[#6B645C] hover:text-[#1F1B18]'
                }`}
              >
                <span>{activeManagementLabel ?? t('Gestão', 'Gestión')}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
                />
                {isManagementActive && (
                  <span className="absolute left-0 right-0 -bottom-[21px] h-[2px] bg-[#5C2A35]" />
                )}
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-3 w-48 bg-white border border-[#E6E2DB] rounded-md shadow-lg py-1.5 z-40">
                  {managementItems.map((item) => {
                    const active = activeRoute === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onNavigate(item.id);
                          setMenuOpen(false);
                        }}
                        className={`block w-full text-left px-4 py-2 text-sm transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#F6EEF0] text-[#5C2A35] font-medium'
                            : 'text-[#1F1B18] hover:bg-[#FAF9F7]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </nav>

        {/* Zone 3: Language toggle + Primary action */}
        <div className="flex items-center gap-2 shrink-0">
          <LanguageSwitcher compact className="hidden sm:inline-flex" />

          <button
            type="button"
            onClick={onNewRecipe}
            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t('Nova receita', 'Nueva receta')}</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 text-[#1F1B18] hover:bg-[#F3F0EB] rounded-md transition-colors"
            aria-label={
              mobileOpen ? t('Fechar menu', 'Cerrar menú') : t('Abrir menu', 'Abrir menú')
            }
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileOpen && (
        <nav
          className="md:hidden border-t border-[#E6E2DB] bg-white px-4 py-2 max-h-[80vh] overflow-y-auto space-y-1"
          aria-label={t('Navegação mobile', 'Navegación móvil')}
        >
          <div className="flex items-center justify-between px-3 py-2.5 border-b border-[#E6E2DB] mb-1">
            <span className="text-xs font-medium text-[#6B645C]">
              {t('Idioma', 'Idioma')}
            </span>
            <LanguageSwitcher compact />
          </div>
          {mobileItems.map((item) => {
            const active = isNavActive(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  setMobileOpen(false);
                }}
                className={`block w-full text-left px-3 py-3 text-sm font-medium rounded-md transition-colors ${
                  active ? 'bg-[#F6EEF0] text-[#5C2A35]' : 'text-[#1F1B18] hover:bg-[#F3F0EB]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      )}
    </header>
  );
}
