/**
 * HARDVO Delivery — app for HARDVO delivery employees (DeliveryApp modules 1–8).
 * Uses the same backend as the customer app: /api/v1/delivery (HARDVO/backend/src/modules/delivery.ts).
 *
 * @format
 */
import React, { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { loadSession, onSessionExpired, saveSession, Session } from './src/api';
import { LoginScreen } from './src/screens/Auth';
import { OrdersScreen } from './src/screens/Orders';
import { OrderDetailScreen } from './src/screens/OrderDetail';
import { PickupScreen } from './src/screens/Pickup';
import { ConfirmScreen } from './src/screens/Confirm';
import { Loading, NavStack, Screen } from './src/ui';
import { CallOverlay } from './src/CallOverlay';

function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    loadSession().then(setSession);
    onSessionExpired(() => setSession(null));
  }, []);

  const logout = async () => {
    await saveSession(null);
    setSession(null);
  };

  return (
    <SafeAreaProvider>
      {session === undefined ? (
        <Screen>
          <Loading />
        </Screen>
      ) : !session ? (
        <LoginScreen onLoggedIn={setSession} />
      ) : (
        <>
          <NavStack
            initial={{ name: 'Orders' }}
            render={r => {
              switch (r.name) {
                case 'Orders':
                  return <OrdersScreen rider={session.rider} onLogout={logout} />;
                case 'OrderDetail':
                  return <OrderDetailScreen key={r.id} id={r.id} />;
                case 'Pickup':
                  return <PickupScreen id={r.id} orderNumber={r.orderNumber} />;
                case 'Confirm':
                  return <ConfirmScreen id={r.id} orderNumber={r.orderNumber} amountToCollect={r.amountToCollect} />;
              }
            }}
          />
          <CallOverlay />
        </>
      )}
    </SafeAreaProvider>
  );
}

export default App;
