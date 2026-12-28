import { ChevronDown, Menu, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ActiveRoute } from '../types';

interface HeaderProps {
  activeRoute: ActiveRoute;
  onNavigate: (route: ActiveRoute) => void;
  onNewRecipe: () => void;
  showOrders?: boolean;
}

const MANAGEMENT_ITEMS: { id: ActiveRoute; label: string }[] = [
  { id: 'customers', label: 'Clientes' },
  { id: 'agenda', label: 'Agenda' },
  { id: 'finance', label: 'Financeiro' },
  { id: 'labels', label: 'Etiquetas' },
  { id: 'settings', label: 'Configurações' },
];

export function Header({ activeRoute, onNavigate, onNewRecipe, showOrders = false }: HeaderProps) {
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

  const primaryItems: { id: ActiveRoute; label: string }[] = showOrders
    ? [
        { id: 'dashboard', label: 'Painel' },
        { id: 'recipes', label: 'Receitas' },
        { id: 'ingredients', label: 'Ingredientes' },
        { id: 'stock', label: 'Estoque' },
        { id: 'orders', label: 'Pedidos' },
      ]
    : [
        { id: 'dashboard', label: 'Painel' },
        { id: 'recipes', label: 'Receitas' },
        { id: 'ingredients', label: 'Ingredientes' },
        { id: 'settings', label: 'Configurações' },
      ];

  const mobileItems: { id: ActiveRoute; label: string }[] = showOrders
    ? [...primaryItems, ...MANAGEMENT_ITEMS]
    : primaryItems;

  const isNavActive = (id: ActiveRoute) => {
    if (activeRoute === 'editor' || activeRoute === 'sheet' || activeRoute === 'produce') {
      return id === 'recipes';
    }
    return activeRoute === id;
  };

  const isManagementActive = MANAGEMENT_ITEMS.some((m) => m.id === activeRoute);
  const activeManagementLabel = MANAGEMENT_ITEMS.find((m) => m.id === activeRoute)?.label;

  return (
    <header className="no-print sticky top-0 z-30 bg-[#FAF9F7]/95 backdrop-blur-sm border-b border-[#E6E2DB]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 md:gap-8">
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={() => {
            onNavigate('dashboard');
            setMobileOpen(false);
            setMenuOpen(false);
          }}
          className="font-display text-xl sm:text-[22px] font-semibold tracking-tight text-[#1F1B18] whitespace-nowrap shrink-0 hover:text-[#5C2A35] transition-colors cursor-pointer"
        >
          Flor de Baunilha
        </button>

        {/* Zone 2: Primary navigation links (desktop) */}
        <nav className="hidden md:flex items-center gap-6" aria-label="Navegação principal">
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
                <span>{activeManagementLabel ?? 'Gestão'}</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
                {isManagementActive && (
                  <span className="absolute left-0 right-0 -bottom-[21px] h-[2px] bg-[#5C2A35]" />
                )}
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-3 w-48 bg-white border border-[#E6E2DB] rounded-md shadow-lg py-1.5 z-40">
                  {MANAGEMENT_ITEMS.map((item) => {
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

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onNewRecipe}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nova receita</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 text-[#1F1B18] hover:bg-[#F3F0EB] rounded-md transition-colors"
            aria-label={mobileOpen ? 'Fechar menu' : 'Abrir menu'}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileOpen && (
        <nav
          className="md:hidden border-t border-[#E6E2DB] bg-white px-4 py-2 max-h-[80vh] overflow-y-auto"
          aria-label="Navegação mobile"
        >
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
