import React, { createContext, useContext, useEffect, useState } from 'react';
import { BackHandler } from 'react-native';

export type RouteName =
  | 'Login'
  | 'Otp'
  | 'UserType'
  | 'PartnerForm'
  | 'Home'
  | 'Categories'
  | 'ProductList'
  | 'ProductDetail'
  | 'Search'
  | 'Assistant'
  | 'Store3D'
  | 'Location'
  | 'Cart'
  | 'Checkout'
  | 'Addresses'
  | 'Payment'
  | 'PaymentFailed'
  | 'Success'
  | 'Orders'
  | 'OrderDetails'
  | 'Tracking'
  | 'Wallet'
  | 'Savings'
  | 'Offers'
  | 'Profile'
  | 'EditProfile'
  | 'PartnerInfo'
  | 'Modules';

export type Route = { name: RouteName; params?: Record<string, any> };

type Nav = {
  route: Route;
  stack: Route[];
  /** Replace the whole stack, e.g. to return to where the user was before logging in. */
  restore: (routes: Route[]) => void;
  push: (name: RouteName, params?: Route['params']) => void;
  back: () => void;
  reset: (name: RouteName, params?: Route['params']) => void;
  replace: (name: RouteName, params?: Route['params']) => void;
};

const Ctx = createContext<Nav | null>(null);

export function NavProvider({
  initial,
  screens,
  children,
}: {
  initial: RouteName;
  screens: Record<RouteName, React.ComponentType>;
  /** Global overlays (e.g. session-expired modal) that need navigation */
  children?: React.ReactNode;
}) {
  const [stack, setStack] = useState<Route[]>([{ name: initial }]);
  const route = stack[stack.length - 1];

  const nav: Nav = {
    route,
    stack,
    restore: routes => setStack(routes.length ? routes : [{ name: initial }]),
    push: (name, params) => setStack(s => [...s, { name, params }]),
    back: () => setStack(s => (s.length > 1 ? s.slice(0, -1) : s)),
    reset: (name, params) => setStack([{ name, params }]),
    replace: (name, params) => setStack(s => [...s.slice(0, -1), { name, params }]),
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length > 1) {
        setStack(s => s.slice(0, -1));
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [stack.length]);

  const Screen = screens[route.name];
  return (
    <Ctx.Provider value={nav}>
      <Screen key={stack.length + route.name} />
      {children}
    </Ctx.Provider>
  );
}

export const useNav = () => useContext(Ctx)!;
