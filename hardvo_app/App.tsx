/**
 * HARDVO — hardware delivered fast.
 * Customer + Partner app. See Profile → "All app modules" for an index.
 * Opens straight into the store as a guest (no prices shown); prices need a login (mobile + OTP).
 * After OTP the user picks Customer / Partner / AOA-RWA / Contractor; the last three fill a registration form first.
 *
 * @format
 */

import React, { useEffect, useState } from 'react';
import { Provider } from 'react-redux';
import { hydrateCache, store } from './src/redux/store';
import { restoreCategories } from './src/api/catalog';
import { loadSession } from './src/api/client';
import { finishFirstRun, loadFirstRun } from './src/firstRun';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavProvider, RouteName } from './src/nav';
import { StoreProvider } from './src/store';
import { authOnly } from './src/ui';
import { LoginScreen, OnboardingGate, OtpScreen, PartnerFormScreen, SessionExpiredModal, UserTypeScreen } from './src/screens/Auth';
import { CategoriesScreen, HomeScreen, ProductListScreen } from './src/screens/Shop';
import { ProductDetailScreen } from './src/screens/Catalog';
import { SearchScreen } from './src/screens/Search';
import { AssistantScreen, AssistantFab } from './src/screens/Assistant';
import { CallOverlay } from './src/CallOverlay';
import { Store3DScreen } from './src/screens/Store3D';
import {
  AddressesScreen,
  CartScreen,
  CheckoutScreen,
  OrderDetailsScreen,
  OrdersScreen,
  PaymentFailedScreen,
  PaymentScreen,
  SuccessScreen,
  TrackingScreen,
} from './src/screens/Order';
import {
  EditProfileScreen,
  LocationScreen,
  ModulesScreen,
  OffersScreen,
  PartnerInfoScreen,
  ProfileScreen,
  SavingsScreen,
  WalletScreen,
} from './src/screens/Account';

// Guests can browse, search, use the 3D store and fill a cart. These need an account:
const BUY = { icon: 'lock', title: 'Log in to place your order', sub: 'Your cart is saved. Verify your mobile number with an OTP to check out.' };
const ACCOUNT = { icon: 'user', title: 'Log in to view your account', sub: 'Orders, addresses, wallet and partner pricing need a verified mobile number.' };

const SCREENS: Record<RouteName, React.ComponentType> = {
  Login: LoginScreen,
  Otp: OtpScreen,
  UserType: UserTypeScreen,
  PartnerForm: PartnerFormScreen,
  Home: HomeScreen,
  Categories: CategoriesScreen,
  ProductList: ProductListScreen,
  ProductDetail: ProductDetailScreen,
  Search: SearchScreen,
  Assistant: AssistantScreen,
  Store3D: Store3DScreen,
  Location: LocationScreen,
  Cart: CartScreen,
  Checkout: authOnly(CheckoutScreen, BUY),
  Addresses: authOnly(AddressesScreen, ACCOUNT),
  Payment: authOnly(PaymentScreen, BUY),
  PaymentFailed: authOnly(PaymentFailedScreen, BUY),
  Success: authOnly(SuccessScreen, BUY),
  Orders: authOnly(OrdersScreen, { icon: 'package', title: 'Log in to see your orders', sub: 'Track deliveries, download invoices and reorder in one tap.', tab: 'Orders' }),
  OrderDetails: authOnly(OrderDetailsScreen, ACCOUNT),
  Tracking: authOnly(TrackingScreen, ACCOUNT),
  Wallet: authOnly(WalletScreen, ACCOUNT),
  Savings: authOnly(SavingsScreen, ACCOUNT),
  Offers: OffersScreen,
  Profile: ProfileScreen,
  EditProfile: authOnly(EditProfileScreen, ACCOUNT),
  PartnerInfo: PartnerInfoScreen,
  Modules: ModulesScreen,
};

function App() {
  // Load the saved API cache first (a few ms) so screens open with data instead of loaders.
  const [hydrated, setHydrated] = useState(false);
  // First launch opens on the welcome / login screen (Zepto-style); afterwards the app opens on Home.
  const [initial, setInitial] = useState<RouteName>('Home');
  useEffect(() => {
    Promise.all([hydrateCache(), loadFirstRun(), loadSession().catch(() => null)])
      .then(([, first, session]) => {
        if (first && session) finishFirstRun(); // already logged in (app update) → no intro
        else if (first) setInitial('Login');
      })
      .finally(() => {
        restoreCategories();
        setHydrated(true);
      });
  }, []);
  if (!hydrated) return null;
  return (
    <Provider store={store}>
      <SafeAreaProvider>
        <StoreProvider>
          <NavProvider initial={initial} screens={SCREENS}>
            <AssistantFab />
            <CallOverlay />
            <OnboardingGate />
            <SessionExpiredModal />
          </NavProvider>
        </StoreProvider>
      </SafeAreaProvider>
    </Provider>
  );
}

export default App;
