package com.fudia.pay.features.payments

import androidx.room.ColumnInfo
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import kotlinx.coroutines.flow.Flow

/** La cola y el historial comparten la clave de idempotencia del evento. */
@Entity(
    tableName = "pending_events",
    indices = [Index(value = ["occurredAtMillis"]), Index(value = ["reported", "createdAtMillis"])],
)
data class PendingEvent(
    @PrimaryKey val providerEventKey: String,
    val provider: String,
    val senderName: String,
    val amount: Double,
    val occurredAtMillis: Long,
    val attempts: Int = 0,
    val createdAtMillis: Long,
    val operationNumber: String? = null,
    @ColumnInfo(defaultValue = "0") val reported: Boolean = false,
)

@Dao
interface PendingEventDao {
    @Query("SELECT * FROM pending_events WHERE reported = 0 ORDER BY createdAtMillis LIMIT :limit")
    suspend fun pending(limit: Int): List<PendingEvent>

    @Query("SELECT * FROM pending_events WHERE occurredAtMillis >= :start AND occurredAtMillis < :end ORDER BY occurredAtMillis DESC")
    fun observeDay(start: Long, end: Long): Flow<List<PendingEvent>>

    @Query("""
        SELECT * FROM pending_events WHERE :provider IS NULL OR provider = :provider
        ORDER BY occurredAtMillis DESC, createdAtMillis DESC, providerEventKey DESC LIMIT :limit
    """)
    fun observeHistory(provider: String?, limit: Int): Flow<List<PendingEvent>>

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insert(event: PendingEvent): Long

    @Query("UPDATE pending_events SET attempts = attempts + 1 WHERE providerEventKey = :key")
    suspend fun markAttempt(key: String)

    @Query("UPDATE pending_events SET reported = 1 WHERE providerEventKey IN (:keys)")
    suspend fun markReported(keys: List<String>)

    @Query("SELECT COUNT(*) FROM pending_events WHERE reported = 0")
    fun countFlow(): Flow<Int>

    @Query("DELETE FROM pending_events")
    suspend fun clear()
}

/** Conserva los eventos pendientes al actualizar la app. */
val PAY_MIGRATION_1_2 = object : Migration(1, 2) {
    override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("ALTER TABLE pending_events ADD COLUMN operationNumber TEXT")
    }
}

val PAY_MIGRATION_2_3 = object : Migration(2, 3) {
    override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("ALTER TABLE pending_events ADD COLUMN reported INTEGER NOT NULL DEFAULT 0")
        db.execSQL("CREATE INDEX index_pending_events_occurredAtMillis ON pending_events (occurredAtMillis)")
        db.execSQL("CREATE INDEX index_pending_events_reported_createdAtMillis ON pending_events (reported, createdAtMillis)")
    }
}

@Database(entities = [PendingEvent::class], version = 3, exportSchema = false)
abstract class PayDatabase : RoomDatabase() {
    abstract fun pendingEventDao(): PendingEventDao
}
