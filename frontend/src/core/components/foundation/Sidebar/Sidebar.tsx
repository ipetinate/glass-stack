import { useLocation } from 'react-router'

import { BackgroundBlur } from '@/core/components/ui/BackgroundBlur'

import { SidebarButton } from './SidebarButton'

export function Sidebar() {
  const { pathname } = useLocation()
  const isActive = (route: string) =>
    route === '/' ? pathname === '/' : pathname.startsWith(route)

  return (
    <BackgroundBlur className="h-full w-full md:max-w-[162px] md:py-10 md:px-5 max-md:order-last max-md:p-1">
      <div className="flex h-full md:flex-col items-center md:gap-14">
        <div className="max-md:hidden">
          <img src="/images/logo.png" />
        </div>

        <div className="flex h-full md:flex-col items-center justify-between md:gap-10 max-md:w-full">
          <nav className="flex md:flex-col md:gap-4 max-md:flex-1 max-md:justify-around">
            <SidebarButton
              to="/"
              active={isActive('/')}
              description="Dashboard"
              icon="LayoutDashboard"
            />
            <SidebarButton
              to="/app-store"
              active={isActive('/app-store')}
              description="Application Store"
              icon="ShoppingBag"
            />
            <SidebarButton
              to="/terminal"
              active={isActive('/terminal')}
              description="Terminal"
              icon="SquareTerminal"
            />
            <SidebarButton
              to="/file-manager"
              active={isActive('/file-manager')}
              description="File Manager"
              icon="Folder"
            />
          </nav>

          <nav>
            <SidebarButton
              to="/settings"
              active={isActive('/settings')}
              description="Settings"
              icon="Settings"
            />
          </nav>
        </div>
      </div>
    </BackgroundBlur>
  )
}
