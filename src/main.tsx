import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import './lib/safeStorage';
import { initPwa } from './lib/pwa';
import './styles.css';
import { StoreProvider } from './lib/store';
import { Layout } from './components/Layout';
import { Welcome } from './pages/Welcome';
import { Home } from './pages/Home';
import { Categories } from './pages/Categories';
import { Shop } from './pages/Shop';
import { ProductPage } from './pages/Product';
import { Checkout } from './pages/Checkout';
import { Account, Login } from './pages/Account';
import { MyOrders, OrderDetail, OrderDone } from './pages/Orders';
import { Addresses, MyReviewsPage, PasswordPage } from './pages/AccountPages';
import { Notifications } from './pages/Notifications';
import { Help } from './pages/Help';
import { Admin } from './pages/Admin';
import { InfoPage } from './pages/InfoPage';
import { Favorites } from './pages/Favorites';
import { Invoice } from './pages/Invoice';
import { ErrorBoundary, NotFound } from './pages/Oops';

initPwa();

function Start() {
  return sessionStorage.getItem('talloubi-welcomed') ? <Navigate to="/home" replace /> : <Welcome />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <HashRouter>
        <ErrorBoundary>
        <Routes>
          <Route path="/" element={<Start />} />
          <Route path="/welcome" element={<Welcome />} />
          <Route element={<Layout />}>
            <Route path="/home" element={<Home />} />
            <Route path="/categories" element={<Categories />} />
            <Route path="/shop" element={<Shop />} />
            <Route path="/preorders" element={<Shop preorderOnly />} />
            <Route path="/product/:id" element={<ProductPage />} />
            <Route path="/cart" element={<Navigate to="/orders?tab=cart" replace />} />
            <Route path="/orders" element={<MyOrders />} />
            <Route path="/orders/:id" element={<OrderDetail />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/help" element={<Help />} />
            <Route path="/account/addresses" element={<Addresses />} />
            <Route path="/account/password" element={<PasswordPage />} />
            <Route path="/account/reviews" element={<MyReviewsPage />} />
            <Route path="/checkout" element={<Checkout />} />
            <Route path="/login" element={<Login />} />
            <Route path="/account" element={<Account />} />
            <Route path="/order/:id" element={<OrderDone />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="/page/:key" element={<InfoPage />} />
            <Route path="/favorites" element={<Favorites />} />
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route path="/invoice/:id" element={<Invoice />} />
        </Routes>
        </ErrorBoundary>
      </HashRouter>
    </StoreProvider>
  </StrictMode>,
);
