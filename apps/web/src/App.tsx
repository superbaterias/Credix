import { Navigate, Route, Routes } from 'react-router-dom';
import PaymentPage from './PaymentPage';

export default function App() {
  return (
    <Routes>
      <Route path="/pagar/:token" element={<PaymentPage />} />
      <Route path="*" element={<Navigate to="/pagar/enlace-no-valido" replace />} />
    </Routes>
  );
}
