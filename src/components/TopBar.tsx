import React, { useEffect, useRef, useState } from 'react';
import { Menu, X } from 'lucide-react';

interface TopBarProps {
  brandName: string;
  activeArea: 'student' | 'admin';
  onGoStudent: () => void;
  onGoAdmin: () => void;
  onScrollTo?: (sectionId: string) => void;
  showLandingLinks?: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  brandName,
  activeArea,
  onGoStudent,
  onGoAdmin,
  onScrollTo,
  showLandingLinks = true,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [activeArea, showLandingLinks]);

  useEffect(() => {
    if (!mobileMenuOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    const handlePointerDown = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [mobileMenuOpen]);

  const handleNavAction = (sectionId?: string) => {
    setMobileMenuOpen(false);
    if (sectionId && onScrollTo) {
      onScrollTo(sectionId);
    } else {
      onGoStudent();
    }
  };

  const handlePortalSwitch = () => {
    setMobileMenuOpen(false);
    if (activeArea === 'student') {
      onGoAdmin();
    } else {
      onGoStudent();
    }
  };

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-30 border-b border-teal-900/10 bg-white/95 backdrop-blur-sm"
    >
      <div className="mx-auto flex h-16 max-w-screen-2xl items-center justify-between gap-2 px-3 sm:gap-6 sm:px-6 lg:px-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            onGoStudent();
          }}
          className="min-w-0 truncate text-base font-bold tracking-tight text-[#134E4A] sm:text-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0F766E]"
        >
          {brandName}
        </button>

        {/* Zone 2: Desktop single-line navigation links */}
        {showLandingLinks ? (
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-5 lg:gap-7 text-sm font-medium text-[#134E4A]/80"
          >
            <button
              type="button"
              onClick={() => handleNavAction('exam-overview')}
              className="hover:text-[#0F766E] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Exam Structure
            </button>
            <button
              type="button"
              onClick={() => handleNavAction('tracks-section')}
              className="hover:text-[#0F766E] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Tracks &amp; Departments
            </button>
            <button
              type="button"
              onClick={() => handleNavAction('candidate-rules')}
              className="hover:text-[#0F766E] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Guidelines
            </button>
          </nav>
        ) : (
          <div className="hidden md:block" />
        )}

        {/* Zone 3: Primary portal action + mobile hamburger */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handlePortalSwitch}
            className="inline-flex h-9 sm:h-10 items-center justify-center rounded-lg bg-[#0F766E] px-3 sm:px-4 text-xs sm:text-sm font-semibold text-white hover:bg-[#115E59] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
          >
            {activeArea === 'student' ? 'Admin Portal' : 'Student Portal'}
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-primary-menu"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-teal-900/15 bg-white text-[#134E4A] hover:bg-[#CCFBF1]/40 transition-colors md:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
          >
            {mobileMenuOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile Dropdown Navigation Menu */}
      {mobileMenuOpen && (
        <nav
          id="mobile-primary-menu"
          aria-label="Mobile navigation"
          className="border-t border-teal-900/10 bg-white px-4 py-3 shadow-md md:hidden"
        >
          <div className="flex flex-col gap-1">
            {showLandingLinks && (
              <>
                <button
                  type="button"
                  onClick={() => handleNavAction('exam-overview')}
                  className="flex min-h-10 w-full items-center rounded-lg px-3 py-2 text-left text-sm font-medium text-[#134E4A] hover:bg-[#CCFBF1]/45"
                >
                  Exam Structure
                </button>
                <button
                  type="button"
                  onClick={() => handleNavAction('tracks-section')}
                  className="flex min-h-10 w-full items-center rounded-lg px-3 py-2 text-left text-sm font-medium text-[#134E4A] hover:bg-[#CCFBF1]/45"
                >
                  Tracks &amp; Departments
                </button>
                <button
                  type="button"
                  onClick={() => handleNavAction('candidate-rules')}
                  className="flex min-h-10 w-full items-center rounded-lg px-3 py-2 text-left text-sm font-medium text-[#134E4A] hover:bg-[#CCFBF1]/45"
                >
                  Guidelines
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handlePortalSwitch}
              className="mt-1 flex min-h-10 w-full items-center justify-center rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#115E59]"
            >
              {activeArea === 'student' ? 'Go to Admin Portal' : 'Back to Student Portal'}
            </button>
          </div>
        </nav>
      )}
    </header>
  );
};
