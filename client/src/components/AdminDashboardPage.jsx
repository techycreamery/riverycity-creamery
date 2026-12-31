import React, { useCallback, useEffect, useState } from 'react';
import textLogo from '../assets/steel-barrel-lockup.svg';
import AdminSmsPanel from './AdminSmsPanel';
import AdminDiscountsPanel from './AdminDiscountsPanel';
import { currency, logoutAdmin, readAdminPlace, saveAdminPlace, saveStockStore, useAdminApi } from './admin/adminApi';
import { confirmLeave } from './admin/UnsavedChanges';
import ComposeDialog from './admin/ComposeDialog';
import OrdersPanel, { ORDER_FILTERS } from './admin/OrdersPanel';
import ChatsPanel from './admin/ChatsPanel';
import TasksPanel from './admin/TasksPanel';
import MessagesPanel from './admin/MessagesPanel';
import CustomersPanel from './admin/CustomersPanel';
import MailingListPanel from './admin/MailingListPanel';
import UsersPanel from './admin/UsersPanel';
import { CampaignsPanel } from './admin/ProductsCampaignsPanels';
import CatalogPanel from './admin/CatalogPanel';
import ProductionPanel from './admin/ProductionPanel';
import BannersPanel from './admin/BannersPanel';
import OrderLayoutPanel from './admin/OrderLayoutPanel';
import SellablePanel from './admin/SellablePanel';
import TeamChatPanel from './admin/TeamChatPanel';
import GroupsPanel from './admin/GroupsPanel';
import SubscriptionsPanel from './admin/SubscriptionsPanel';
import ConnectionsPanel from './admin/ConnectionsPanel';
import NotificationsPanel from './admin/NotificationsPanel';
import SiteSetupPanel from './admin/SiteSetupPanel';
import SocialsPanel from './admin/SocialsPanel';
import StoresPanel from './admin/StoresPanel';
import DevicesPanel from './admin/DevicesPanel';
import NotificationBell from './admin/NotificationBell';
import RewardsPanel from './admin/RewardsPanel';
import MessageBuilderPanel from './admin/MessageBuilderPanel';
import SalesPanel from './admin/SalesPanel';
import TrafficPanel from './admin/TrafficPanel';
import ExperimentsPanel from './admin/ExperimentsPanel';
import MyPhoto from './admin/MyPhoto';
import PricingPanel from './admin/PricingPanel';
import StockPanel from './admin/StockPanel';
import SupplierOrdersPanel from './admin/SupplierOrdersPanel';
import DeliveriesPanel from './admin/DeliveriesPanel';

// Which tabs a person sees: those their permissions allow (null: everyone signed in).
// Roles and their permissions are set under Settings → Users.
const TABS = [
  { id: 'Orders', group: 'Work', needs: 'orders.view' },
  { id: 'Deliveries', group: 'Work', needs: 'orders.view' },
  { id: 'Tasks', group: 'Work', needs: 'tasks.use' },
  { id: 'Team Chat', group: 'Work', needs: null },
  { id: 'Customers', group: 'Customers', needs: 'customers.manage' },
  { id: 'Chats', label: 'Website chats', group: 'Customers', needs: 'chats.use' },
  { id: 'Messages', label: 'Sent messages', group: 'Customers', needs: 'chats.use' },
  { id: 'Subscriptions', group: 'Customers', needs: 'customers.manage' },
  { id: 'Products', group: 'Inventory', needs: 'catalog.view' },
  { id: 'Stock', group: 'Inventory', needs: 'catalog.view' },
  { id: 'Supplier orders', group: 'Inventory', needs: 'catalog.view' },
  { id: 'Schedule', group: 'Production', needs: 'production.use' },
  { id: 'Recipes', group: 'Production', needs: 'catalog.view' },
  { id: 'Equipment', group: 'Equipment', needs: 'catalog.view' },
  { id: 'Pricing', group: 'Pricing', needs: 'pricing.view' },
  { id: 'Discounts', group: 'Pricing', needs: 'marketing.manage' },
  { id: 'Campaigns', group: 'Marketing', needs: 'marketing.manage' },
  { id: 'Texts', group: 'Marketing', needs: 'marketing.manage' },
  { id: 'Socials', group: 'Marketing', needs: 'marketing.manage' },
  { id: 'Mailing List', group: 'Marketing', needs: 'customers.manage' },
  { id: 'Rewards', group: 'Marketing', needs: 'marketing.manage' },
  { id: 'Message builder', group: 'Marketing', needs: 'marketing.manage' },
  { id: 'Banners', group: 'Website', needs: 'website.manage' },
  { id: 'Order Page', group: 'Website', needs: 'website.manage' },
  { id: 'A/B tests', group: 'Website', needs: 'reports.view' },
  { id: 'Sales', group: 'Reports', needs: 'reports.view' },
  { id: 'Traffic', group: 'Reports', needs: 'reports.view' },
  { id: 'Stores', label: 'Stores & territories', group: 'Settings', needs: null },
  { id: 'Users', group: 'Settings', needs: 'users.manage' },
  { id: 'Groups', label: 'Team groups', group: 'Settings', needs: 'team.groups' },
  { id: 'Devices', group: 'Settings', needs: 'devices.manage' },
  { id: 'Notifications', group: 'Settings', needs: null },
  { id: 'Connections', group: 'Settings', needs: 'connections.manage' },
  { id: 'Site Setup', group: 'Settings', needs: 'site.setup' }
];
const GROUPS = ['Work', 'Customers', 'Inventory', 'Production', 'Equipment', 'Pricing', 'Marketing', 'Website', 'Reports', 'Settings'];

function readTab() {
  const raw = decodeURIComponent(window.location.hash.replace('#', ''));
  // Old links: Merchandise is under Products now, and Production is called Schedule.
  const hash = { Merchandise: 'Products', Production: 'Schedule' }[raw] || raw;
  return TABS.some((tab) => tab.id === hash) ? hash : 'Orders';
}

function AdminDashboardPage() {
  const { session, request, authHeaders } = useAdminApi();
  const role = session?.admin?.role || 'owner';
  // Who's signed in, with their permissions and photo (from /me).
  const [profile, setProfile] = useState(null);
  // The place being looked at and the places this person can switch to (from /me).
  const [place, setPlace] = useState(null);
  const [placeList, setPlaceList] = useState([]);
  // The stores in the place being looked at, and which one the stock screens count at.
  const [scopeStores, setScopeStores] = useState([]);
  const [countingAt, setCountingAt] = useState('');
  const permissions = profile?.permissions || [];
  const has = (key) => permissions.includes(key);
  const [activeTab, setActiveTab] = useState(readTab);
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [draft, setDraft] = useState(null);
  const [taskPrefill, setTaskPrefill] = useState(null);
  const [focusOrderId, setFocusOrderId] = useState('');
  const [messagesKey, setMessagesKey] = useState(0);
  const [error, setError] = useState('');
  const [orderFilter, setOrderFilter] = useState('open');
  const [orderCounts, setOrderCounts] = useState({});
  const [navOpen, setNavOpen] = useState(false);
  const [team, setTeam] = useState([]);
  const [groups, setGroups] = useState([]);
  const [me, setMe] = useState(session?.admin?.id || '');
  const [chatUnread, setChatUnread] = useState(0);
  const [focusTaskId, setFocusTaskId] = useState('');
  const [focusThread, setFocusThread] = useState('');
  const [focusEmail, setFocusEmail] = useState('');

  // Screens whose counts are one store's ("Counting at" picks it when there are several).
  const STOCK_TABS = ['Products', 'Recipes', 'Stock', 'Schedule', 'Supplier orders', 'Equipment'];
  // Website-wide screens only make sense for the whole company.
  const COMPANY_TABS = ['Traffic', 'A/B tests'];
  const tabs = profile ? TABS.filter((tab) => (!tab.needs || has(tab.needs)) && (!place || place.all || !COMPANY_TABS.includes(tab.id))) : [];
  const badge = { Orders: overview?.openOrders, Chats: overview?.openChats, Tasks: overview?.myOpenTasks || overview?.openTasks, 'Team Chat': chatUnread };

  const loadOverview = useCallback(async () => {
    try {
      setOverview((await request('/overview')).totals);
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  const loadUsers = useCallback(async () => {
    try {
      setUsers((await request('/users')).users || []);
    } catch {
      setUsers([]);
    }
    try {
      const payload = await request('/team');
      setTeam(payload.team || []);
      setGroups(payload.groups || []);
      setMe(payload.me || '');
    } catch {
      setTeam([]);
    }
  }, [request]);

  // Keeps the unread team-chat count current while you're elsewhere.
  const loadChatUnread = useCallback(async () => {
    try {
      setChatUnread((await request('/team/threads')).unread || 0);
    } catch {
      // ignore; the bell shows connection problems
    }
  }, [request]);

  useEffect(() => {
    if (!session?.token) {
      window.location.assign('/admin/login');
      return;
    }
    request('/me')
      .then((payload) => {
        setProfile(payload.admin);
        setPlace(payload.place || null);
        setPlaceList(payload.places || []);
        setScopeStores(payload.stores || []);
        setCountingAt(payload.stockStoreId || '');
        // The server answers for the place asked for only if this person may see it.
        if (payload.place?.key && payload.place.key !== readAdminPlace()) saveAdminPlace(payload.place.key);
      })
      .catch(() => setProfile({ permissions: [] }));
    loadOverview();
    loadUsers();
    loadChatUnread();
    const timer = setInterval(() => {
      loadChatUnread();
      loadOverview();
    }, 30000);
    return () => clearInterval(timer);
  }, [session, loadOverview, loadUsers, loadChatUnread]);

  // Switching the stock store reloads too (Products, Stock, Schedule all follow it).
  const switchStockStore = async (id) => {
    if (!id || id === countingAt) return;
    if (!(await confirmLeave())) return;
    saveStockStore(id);
    window.location.reload();
  };

  // Switching place reloads the back office, so every screen starts fresh there.
  const switchPlace = async (key) => {
    if (!key || key === place?.key) return;
    if (!(await confirmLeave())) return;
    saveAdminPlace(key);
    window.location.reload();
  };

  const openTab = async (id) => {
    if (id !== activeTab && !(await confirmLeave())) return;
    setActiveTab(id);
    setNavOpen(false);
    // Each screen is a step the browser's Back button can return to.
    if (id !== activeTab) window.history.pushState(null, '', `#${encodeURIComponent(id)}`);
  };

  // Back, Forward, or a changed address: show that screen, unless there are unsaved changes to keep.
  useEffect(() => {
    const onHistory = async () => {
      const id = readTab();
      if (id === activeTab) return;
      if (await confirmLeave()) {
        setActiveTab(id);
        setNavOpen(false);
      } else {
        window.history.pushState(null, '', `#${encodeURIComponent(activeTab)}`);
      }
    };
    window.addEventListener('popstate', onHistory);
    return () => window.removeEventListener('popstate', onHistory);
  }, [activeTab]);

  const openOrder = (orderId) => {
    setFocusOrderId(orderId);
    openTab('Orders');
  };

  const openCustomer = (email) => {
    setFocusEmail(email);
    openTab('Customers');
  };

  // Where a notification's link goes.
  const follow = (link) => {
    if (!link) return;
    if (link.tab === 'Orders' && link.orderId) return openOrder(link.orderId);
    if (link.tab === 'Customers' && link.customerEmail) return openCustomer(link.customerEmail);
    if (link.tab === 'Tasks') setFocusTaskId(link.taskId || '');
    if (link.tab === 'Team Chat' || link.tab === 'Team') {
      setFocusThread(link.thread || 'team');
      return openTab('Team Chat');
    }
    if (tabs.some((tab) => tab.id === link.tab)) openTab(link.tab);
  };

  const addTask = (prefill) => {
    setTaskPrefill({ ...prefill, at: Date.now() });
    openTab('Tasks');
  };

  if (!session?.token) {
    return null;
  }
  const shownTab = !profile || tabs.some((tab) => tab.id === activeTab) ? activeTab : tabs[0]?.id || '';

  const shared = { request, onCompose: setDraft, onRefreshOverview: loadOverview };

  return (
    <section className="admin-shell">
      <div className="section admin-section">
        <div className="admin-topbar">
          <img className="brand-wordmark brand-lockup" src={textLogo} alt="Steel Barrel Creamery" />
          {placeList.length > 1 ? (
            <label className="admin-place-switcher">
              <span className="admin-place-label">Looking at</span>
              <select value={place?.key || ''} onChange={(event) => switchPlace(event.target.value)} aria-label="Store or group to look at">
                {placeList.map((entry) => (
                  <option key={entry.key} value={entry.key} disabled={entry.kind === 'store' && entry.active === false && entry.key !== place?.key}>
                    {'\u2003'.repeat(Math.max(0, entry.depth - (placeList[0]?.depth || 0)))}
                    {entry.name}
                    {entry.kind === 'group' ? ` (${entry.level}, ${entry.storeCount} store${entry.storeCount === 1 ? '' : 's'})` : ''}
                    {entry.kind === 'company' ? ` (${entry.storeCount} store${entry.storeCount === 1 ? '' : 's'})` : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {scopeStores.length > 1 && STOCK_TABS.includes(shownTab) ? (
            <label className="admin-place-switcher">
              <span className="admin-place-label">{shownTab === 'Equipment' ? 'Store' : 'Counting at'}</span>
              <select value={countingAt} onChange={(event) => switchStockStore(event.target.value)} aria-label="Store whose stock to show">
                {scopeStores.map((entry) => (
                  <option key={entry.id} value={entry.id}>{entry.name}</option>
                ))}
              </select>
            </label>
          ) : null}
          <div className="admin-topbar-actions">
            <NotificationBell request={request} onOpen={follow} team={team} />
            <span>
              <MyPhoto request={request} authHeaders={authHeaders} profile={profile} onChange={(photoUrl) => { setProfile((current) => ({ ...current, photoUrl })); loadUsers(); }} onPin={(hasPin) => setProfile((current) => ({ ...current, hasPin }))} />
              {session.admin?.name || session.admin?.email} · {profile?.roleName || role[0].toUpperCase() + role.slice(1)}
            </span>
            <button type="button" className="account-nav-button" onClick={async () => { if (await confirmLeave()) logoutAdmin(); }}>
              Logout
            </button>
          </div>
        </div>


        {error ? <p className="account-error">{error}</p> : null}

        <button type="button" className="admin-nav-toggle" onClick={() => setNavOpen((open) => !open)} aria-expanded={navOpen}>
          ☰ {TABS.find((tab) => tab.id === shownTab)?.label || shownTab}
        </button>

        <div className="admin-layout">
          <nav className={`admin-nav${navOpen ? ' is-open' : ''}`} aria-label="Back office">
            {GROUPS.map((group) => {
              const items = tabs.filter((tab) => tab.group === group);
              if (!items.length) return null;
              return (
                <div className="admin-nav-group" key={group}>
                  <span className="admin-nav-heading">{group}</span>
                  {items.map((tab) => (
                    <React.Fragment key={tab.id}>
                      <button
                        type="button"
                        className={`admin-nav-item${shownTab === tab.id ? ' is-active' : ''}`}
                        aria-current={shownTab === tab.id ? 'page' : undefined}
                        onClick={() => openTab(tab.id)}
                      >
                        <span>{tab.label || tab.id}</span>
                        {badge[tab.id] ? <span className="admin-nav-count">{badge[tab.id]}</span> : null}
                      </button>
                      {tab.id === 'Orders' && shownTab === 'Orders' ? (
                        <div className="admin-nav-sub">
                          {ORDER_FILTERS.map((entry) => (
                            <button
                              key={entry.id}
                              type="button"
                              className={`admin-nav-subitem${orderFilter === entry.id ? ' is-active' : ''}`}
                              onClick={() => {
                                setOrderFilter(entry.id);
                                setNavOpen(false);
                              }}
                            >
                              <span>{entry.label}</span>
                              <span className="admin-nav-subcount">{orderCounts[entry.id] || 0}</span>
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </React.Fragment>
                  ))}
                </div>
              );
            })}
          </nav>

          <div className="admin-main">
            {overview && has('orders.view') ? (
              <div className="admin-stat-strip">
                <span>
                  <strong>{overview.openOrders}</strong> open orders
                </span>
                <span>
                  <strong>{currency(overview.amountDue)}</strong> to collect
                </span>
                <span>
                  <strong>{overview.openChats}</strong> open chats
                </span>
                <span>
                  <strong>{overview.openTasks}</strong> open tasks
                </span>
                <span>
                  <strong>{overview.subscribers}</strong> on mailing list
                </span>
              </div>
            ) : null}
          {shownTab === 'Orders' ? <OrdersPanel {...shared} onAddTask={addTask} focusOrderId={focusOrderId} filter={orderFilter} onFilterChange={setOrderFilter} onCounts={setOrderCounts} team={team} groups={groups} me={me} canRefund={has('orders.refund')} /> : null}
          {shownTab === 'Chats' ? <ChatsPanel {...shared} onOpenOrder={openOrder} stores={placeList.filter((entry) => entry.kind === 'store')} /> : null}
          {shownTab === 'Tasks' ? <TasksPanel {...shared} team={team} groups={groups} me={me} canEditRules={has('tasks.rules')} prefill={taskPrefill} focusTaskId={focusTaskId} onOpenOrder={openOrder} /> : null}
          {shownTab === 'Team Chat' ? <TeamChatPanel request={request} team={team} groups={groups} me={me} focusThread={focusThread} onOpenOrder={openOrder} onOpenCustomer={openCustomer} onUnread={setChatUnread} /> : null}
          {shownTab === 'Messages' ? <MessagesPanel request={request} onOpenOrder={openOrder} refreshKey={messagesKey} /> : null}
          {shownTab === 'Customers' ? <CustomersPanel {...shared} onOpenOrder={openOrder} focusEmail={focusEmail} team={team} groups={groups} me={me} /> : null}
          {shownTab === 'Mailing List' ? <MailingListPanel request={request} /> : null}
          {shownTab === 'Connections' ? <ConnectionsPanel request={request} /> : null}
          {shownTab === 'Notifications' ? <NotificationsPanel request={request} /> : null}
          {shownTab === 'Site Setup' ? <SiteSetupPanel request={request} /> : null}
          {shownTab === 'Socials' ? <SocialsPanel request={request} authHeaders={authHeaders} /> : null}
          {shownTab === 'Subscriptions' ? <SubscriptionsPanel request={request} onCompose={setDraft} onOpenOrder={openOrder} /> : null}
          {shownTab === 'Discounts' ? <AdminDiscountsPanel authHeaders={authHeaders} /> : null}
          {shownTab === 'Texts' ? <AdminSmsPanel authHeaders={authHeaders} /> : null}
          {shownTab === 'Campaigns' ? <CampaignsPanel request={request} /> : null}
          {shownTab === 'Deliveries' ? <DeliveriesPanel request={request} onOpenOrder={openOrder} /> : null}
          {shownTab === 'Rewards' ? <RewardsPanel request={request} /> : null}
          {shownTab === 'Message builder' ? <MessageBuilderPanel request={request} /> : null}
          {shownTab === 'Sales' ? <SalesPanel request={request} onLook={switchPlace} /> : null}
          {shownTab === 'Traffic' ? <TrafficPanel request={request} can={has} /> : null}
          {shownTab === 'A/B tests' ? <ExperimentsPanel request={request} authHeaders={authHeaders} can={has} /> : null}
          {shownTab === 'Products' ? <SellablePanel key="products" request={request} canEdit={has('catalog.edit')} authHeaders={authHeaders} /> : null}
          {shownTab === 'Pricing' ? <PricingPanel request={request} /> : null}
          {shownTab === 'Stock' ? <StockPanel request={request} onOpenOrder={openOrder} canEdit={has('catalog.edit')} canStock={has('catalog.stock')} /> : null}
          {shownTab === 'Supplier orders' ? <SupplierOrdersPanel request={request} /> : null}
          {shownTab === 'Banners' ? <BannersPanel request={request} authHeaders={authHeaders} /> : null}
          {shownTab === 'Order Page' ? <OrderLayoutPanel request={request} /> : null}
          {shownTab === 'Schedule' ? <ProductionPanel request={request} onOpenOrder={openOrder} canEdit={has('production.link')} /> : null}
          {shownTab === 'Recipes' ? <CatalogPanel key="recipes" request={request} canEdit={has('catalog.edit')} canStock={has('catalog.stock')} authHeaders={authHeaders} /> : null}
          {shownTab === 'Equipment' ? <CatalogPanel key="equipment" mode="equipment" request={request} canEdit={has('catalog.edit')} canStock={has('catalog.stock')} authHeaders={authHeaders} /> : null}
          {shownTab === 'Users' ? <UsersPanel request={request} authHeaders={authHeaders} users={users} groups={groups} currentUser={{ ...session.admin, role: profile?.role || role }} onChanged={loadUsers} onCompose={setDraft} rolesEditable={!place || place.all} /> : null}
          {shownTab === 'Stores' ? <StoresPanel request={request} canEdit={has('website.manage')} canTerritories={has('territories.manage')} /> : null}
          {shownTab === 'Devices' ? <DevicesPanel request={request} currentUser={session.admin} /> : null}
          {shownTab === 'Groups' ? <GroupsPanel request={request} team={team} groups={groups} onChanged={loadUsers} /> : null}
          </div>
        </div>
      </div>

      <ComposeDialog
        draft={draft}
        request={request}
        onClose={() => setDraft(null)}
        onSent={() => {
          setMessagesKey((key) => key + 1);
          if (draft?.onSent) draft.onSent();
        }}
      />
    </section>
  );
}

export default AdminDashboardPage;
