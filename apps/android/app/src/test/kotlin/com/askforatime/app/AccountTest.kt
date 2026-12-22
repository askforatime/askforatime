package com.askforatime.app

import com.askforatime.app.account.Account
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AccountTest {
    @Test
    fun `reads a link however it is typed`() {
        val hosted = "https://sam.askforatime.com"
        for (typed in listOf("sam", " Sam ", "sam.askforatime.com", "https://sam.askforatime.com/30min")) {
            assertEquals(hosted, Account.originOf(typed))
        }
        assertEquals("https://book.example.com", Account.originOf("book.example.com/"))
    }

    @Test
    fun `refuses what isn't a secure web address`() {
        for (typed in listOf("", "sam tim", "http://book.example.com", "https://a@book.example.com", "https://")) {
            assertNull(typed, Account.originOf(typed))
        }
    }

    @Test
    fun `knows which links we run, and never prints a key`() {
        assertTrue(Account("https://sam.askforatime.com", "secret").isHosted)
        assertFalse(Account("https://notaskforatime.com", "secret").isHosted)
        assertFalse("secret" in Account("https://sam.askforatime.com", "secret").toString())
    }
}
