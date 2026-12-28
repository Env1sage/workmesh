import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ActivityController } from './activity/activity.controller.js';
import { AlertsService } from './alerts/alerts.service.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthGuard } from './auth/auth.guard.js';
import { AuthService } from './auth/auth.service.js';
import { Mailer } from './auth/mailer.js';
import { AccessService } from './clients/access.service.js';
import { ClientsController } from './clients/clients.controller.js';
import { ClientsService } from './clients/clients.service.js';
import { Db } from './common/db.js';
import { DashboardController } from './dashboard/dashboard.controller.js';
import { DesignsController } from './designs/designs.controller.js';
import { DesignsService } from './designs/designs.service.js';
import { InvoicesController } from './invoices/invoices.controller.js';
import { InvoicesService } from './invoices/invoices.service.js';
import { MonthsService } from './months/months.service.js';
import { PeopleController } from './people/people.controller.js';
import { PeopleService } from './people/people.service.js';
import { PortalController } from './portal/portal.controller.js';
import { PortalService } from './portal/portal.service.js';
import { DiscussionsController } from './discussions/discussions.controller.js';
import { ReferencesController } from './references/references.controller.js';
import { ReferencesService } from './references/references.service.js';
import { ExitService } from './clients/exit.service.js';
import { RecordsController } from './clients/records.controller.js';
import { RecordsService } from './clients/records.service.js';
import { HealthController } from './common/health.controller.js';
import { AccessEndService } from './hr/access-end.service.js';
import { HiringService } from './hr/hiring.service.js';
import { HrController } from './hr/hr.controller.js';
import { PayrollService } from './hr/payroll.service.js';
import { StaffService } from './hr/staff.service.js';
import { TimeService } from './hr/time.service.js';
import { MailAdminService } from './mail/admin.service.js';
import { MailController } from './mail/mail.controller.js';
import { MailboxService } from './mail/mailbox.service.js';
import { ReceivingService } from './mail/receiving.service.js';
import { ReportsController } from './reports/reports.controller.js';
import { ReportsService } from './reports/reports.service.js';
import { TasksController } from './tasks/tasks.controller.js';
import { TasksService } from './tasks/tasks.service.js';

@Module({
  controllers: [AuthController, PeopleController, ClientsController, TasksController, DesignsController, DashboardController, PortalController, InvoicesController, ActivityController, DiscussionsController, ReferencesController, ReportsController, MailController, RecordsController, HrController, HealthController],
  providers: [
    Db, Mailer, AuthService, PeopleService, AccessService, ClientsService, MonthsService, TasksService, DesignsService, PortalService, InvoicesService, AlertsService, ReferencesService, ReportsService, MailboxService, ReceivingService, MailAdminService, ExitService, RecordsService, StaffService, TimeService, PayrollService, HiringService, AccessEndService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
