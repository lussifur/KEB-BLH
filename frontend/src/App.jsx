import { Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import { RequireRole } from './components/ui';
import Home from './pages/Home';
import About from './pages/About';
import VolumesCompendiums from './pages/VolumesCompendiums';
import HowToJoin from './pages/HowToJoin';
import OfficeBearers from './pages/OfficeBearers';
import BoardsOfDignitaries from './pages/BoardsOfDignitaries';
import Officials from './pages/Officials';
import RoomsHalls from './pages/RoomsHalls';
import Gallery from './pages/Gallery';
import Contact from './pages/Contact';
import GuestRoom from './pages/GuestRoom';
import GuestBooking from './pages/GuestBooking';
import ApplyMembership from './pages/ApplyMembership';
import Login from './pages/Login';
import RegisterMember from './pages/RegisterMember';
import Dashboard from './pages/Dashboard';
import BookRoom from './pages/BookRoom';
import AdminLayout from './pages/admin/AdminLayout';
import Overview from './pages/admin/Overview';
import Members from './pages/admin/Members';
import Applications from './pages/admin/Applications';
import Register from './pages/admin/Register';
import Fees from './pages/admin/Fees';
import Signup from './pages/Signup';
import Privacy from './pages/Privacy';
import Terms from './pages/Terms';
import ByeLaws from './pages/ByeLaws';
import ByeLawsAdmin from './pages/admin/ByeLawsAdmin';
import Bookings from './pages/admin/Bookings';
import GalleryAdmin from './pages/admin/GalleryAdmin';
import People from './pages/admin/People';
import SiteContent from './pages/admin/SiteContent';
import Inquiries from './pages/admin/Inquiries';
import Master from './pages/admin/Master';

const ADMINS = ['admin', 'master_admin'];

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/about" element={<About />} />
        <Route path="/volumes-and-compendiums" element={<VolumesCompendiums />} />
        <Route path="/how-to-join" element={<HowToJoin />} />
        <Route path="/bye-laws" element={<ByeLaws />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/office-bearers" element={<OfficeBearers />} />
        <Route path="/boards-of-dignitaries" element={<BoardsOfDignitaries />} />
        <Route path="/officials" element={<Officials />} />
        <Route path="/rooms" element={<RoomsHalls />} />
        <Route path="/gallery" element={<Gallery />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/guest-room" element={<GuestRoom />} />
        <Route path="/guest-booking/:id" element={<GuestBooking />} />
        <Route path="/apply-membership" element={<ApplyMembership />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/register" element={<RegisterMember />} />
        <Route path="/dashboard" element={<RequireRole roles={['member', ...ADMINS]}><Dashboard /></RequireRole>} />
        <Route path="/book" element={<RequireRole roles={['member']}><BookRoom /></RequireRole>} />
        <Route path="/admin" element={<RequireRole roles={ADMINS}><AdminLayout /></RequireRole>}>
          <Route index element={<Overview />} />
          <Route path="members" element={<Members />} />
          <Route path="applications" element={<Applications />} />
          <Route path="bookings" element={<Bookings />} />
          <Route path="register" element={<Register />} />
          <Route path="fees" element={<Fees />} />
          <Route path="inquiries" element={<Inquiries />} />
          <Route path="gallery" element={<GalleryAdmin />} />
          <Route path="people" element={<People />} />
          <Route path="site" element={<SiteContent />} />
          <Route path="bylaws" element={<ByeLawsAdmin />} />
          <Route path="master" element={<Master />} />
        </Route>
        <Route path="/master" element={<Navigate to="/admin/master" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
