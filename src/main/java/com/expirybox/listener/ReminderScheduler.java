package com.expirybox.listener;

import com.expirybox.service.ReminderService;
import jakarta.servlet.ServletContextEvent;
import jakarta.servlet.ServletContextListener;
import jakarta.servlet.annotation.WebListener;

import java.sql.SQLException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.logging.Level;
import java.util.logging.Logger;

@WebListener
public class ReminderScheduler implements ServletContextListener {
    private static final Logger LOGGER = Logger.getLogger(ReminderScheduler.class.getName());
    private static final long DEMO_USER_ID = 1L;
    private ScheduledExecutorService executor;

    @Override
    public void contextInitialized(ServletContextEvent event) {
        executor = Executors.newSingleThreadScheduledExecutor(task -> {
            Thread thread = new Thread(task, "expirybox-reminders");
            thread.setDaemon(true);
            return thread;
        });
        executor.scheduleWithFixedDelay(this::run, 0, 1, TimeUnit.MINUTES);
    }

    @Override
    public void contextDestroyed(ServletContextEvent event) {
        if (executor != null) {
            executor.shutdownNow();
        }
    }

    private void run() {
        try {
            new ReminderService().generateDueReminders(DEMO_USER_ID, LocalDate.now(), LocalTime.now());
        } catch (SQLException e) {
            LOGGER.log(Level.WARNING, "Unable to generate expiry reminders.", e);
        }
    }
}
