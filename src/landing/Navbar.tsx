import { LogoLockup } from '../components/LogoMark';
import { HIDE_PRICING } from '../lib/siteMode';
import React, { useState } from 'react';
import { ArrowUpRight, ChevronDown, Menu, X, Sun, Moon } from 'lucide-react';

interface NavbarProps {
  onOpenUpload: () => void;
  onSignIn: () => void;
  onOpenExemplars: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ onOpenUpload, onSignIn, onOpenExemplars, theme, onToggleTheme }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [subjectsOpen, setSubjectsOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 bg-white/90 dark:bg-[#0b1120]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80 transition-colors">
      <div className="w-full px-5 sm:px-10 lg:px-16 2xl:px-24">
        <div className="flex items-center justify-between gap-8 h-18">
          {/* Zone 1: Brand Wordmark (Single text element in display face, no subtext pill) */}
          <a
            href="#"
            className="flex items-center text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            <LogoLockup />
          </a>

          {/* Zone 2: 4-5 Clean single-line text navigation links */}
          <nav
            aria-label="Main Navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-200"
          >
            <div
              className="relative shrink-0"
              onMouseEnter={() => setSubjectsOpen(true)}
              onMouseLeave={() => setSubjectsOpen(false)}
            >
              <button
                type="button"
                aria-haspopup="true"
                aria-expanded={subjectsOpen}
                onClick={() => setSubjectsOpen((v) => !v)}
                onKeyDown={(e) => { if (e.key === 'Escape') setSubjectsOpen(false); }}
                className="inline-flex items-center gap-1 hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap"
              >
                Subjects <ChevronDown className="w-4 h-4" />
              </button>
              {subjectsOpen && (
                <div className="absolute left-0 top-full pt-2 w-72">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#10182b] shadow-xl p-2">
                    <a href="/ib-sports-science-ia/" className="block rounded-lg px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800">
                      <span className="block text-slate-900 dark:text-white">IB Sports Science (SEHS)</span>
                      <span className="block text-xs text-amber-600 dark:text-amber-300">Live · first assessment 2026 · guides and free downloads</span>
                    </a>
                    <a href="#subjects" onClick={() => setSubjectsOpen(false)} className="block rounded-lg px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800">
                      <span className="block text-slate-900 dark:text-white">All subjects</span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">Biology, Chemistry, Physics and more coming soon</span>
                    </a>
                  </div>
                </div>
              )}
            </div>
            <a
              href="#interactive-demo"
              className="hidden lg:inline hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Live Annotation
            </a>
            <a
              href="#how-it-works"
              className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <a
              href="#criteria"
              className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              SEHS Criteria
            </a>
            {!HIDE_PRICING && (
            <a
              href="#pricing"
              className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Pricing
            </a>
            )}
            <a
              href="#faq"
              className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              FAQ
            </a>
          </nav>

          {/* Zone 3: 1 Primary Action + Theme Toggle */}
          <div className="hidden md:flex items-center gap-3 shrink-0">
            <button onClick={onOpenExemplars} className="px-3 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer">Exemplars</button>
            <button onClick={onSignIn} className="px-3 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer">Sign in</button>
            {/* Theme Toggle Button */}
            <button
              onClick={onToggleTheme}
              className="p-2 text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700/80 rounded-lg transition-colors cursor-pointer border border-slate-200 dark:border-slate-700/80"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>

            <button
              onClick={onOpenUpload}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-slate-950 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 rounded-lg shadow-lg shadow-amber-500/15 transition-all active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Try free review</span>
              <ArrowUpRight className="w-4 h-4 text-slate-950" />
            </button>
          </div>

          {/* Mobile menu hamburger toggle & mobile theme button */}
          <div className="flex md:hidden items-center gap-2">
            <button
              onClick={onToggleTheme}
              className="p-2 text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-md"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10182b] px-4 pt-3 pb-5 space-y-3">
          <nav className="flex flex-col space-y-2 text-sm font-medium text-slate-700 dark:text-slate-200">
            <a
              href="/ib-sports-science-ia/"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded-md text-amber-600 dark:text-amber-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              SEHS IA Hub (first assessment 2026)
            </a>
            <a
              href="#subjects"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            >
              Subjects
            </a>
            <a
              href="#interactive-demo"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            >
              Live Annotation
            </a>
            <a
              href="#how-it-works"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            >
              How It Works
            </a>
            <a
              href="#criteria"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            >
              SEHS Criteria
            </a>
            {!HIDE_PRICING && (
            <a
              href="#pricing"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            >
              Pricing
            </a>
            )}
            <a
              href="#faq"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            >
              FAQ
            </a>
          </nav>
          <div className="pt-2">
            <button
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenUpload();
              }}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg shadow-sm"
            >
              <span>Try free review</span>
              <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
