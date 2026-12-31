// The webview can replace or delete a credential but cannot read it back.
#[cfg(windows)]
mod platform {
    use std::{io::Error, ptr};
    use windows_sys::Win32::Security::Credentials::*;
    fn name() -> Vec<u16> {
        "Leafmark/PlusVibeAPI\0".encode_utf16().collect()
    }
    pub fn read() -> Result<Option<String>, String> {
        let mut p = ptr::null_mut();
        // CredReadW owns the allocation up to our CredFree call. Copy only its blob.
        unsafe {
            if CredReadW(name().as_ptr(), CRED_TYPE_GENERIC, 0, &mut p) == 0 {
                return if Error::last_os_error().raw_os_error() == Some(1168) {
                    Ok(None)
                } else {
                    Err("Не удалось открыть хранилище Windows".into())
                };
            }
            let entry = &*p;
            let value = if entry.CredentialBlob.is_null() || entry.CredentialBlobSize == 0 {
                None
            } else {
                String::from_utf8(
                    std::slice::from_raw_parts(
                        entry.CredentialBlob,
                        entry.CredentialBlobSize as usize,
                    )
                    .to_vec(),
                )
                .ok()
            };
            CredFree(p.cast());
            Ok(value)
        }
    }
    pub fn replace(key: &str) -> Result<(), String> {
        let mut target = name();
        // The target name and key buffer live through the synchronous Win32 call.
        let ok = unsafe {
            if key.is_empty() {
                if read()?.is_none() {
                    return Ok(());
                }
                CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0)
            } else {
                let item = CREDENTIALW {
                    Type: CRED_TYPE_GENERIC,
                    TargetName: target.as_mut_ptr(),
                    Persist: CRED_PERSIST_LOCAL_MACHINE,
                    CredentialBlobSize: key.len() as u32,
                    CredentialBlob: key.as_ptr() as *mut u8,
                    ..Default::default()
                };
                CredWriteW(&item, 0)
            }
        };
        if ok == 0 {
            Err("Не удалось изменить ключ в хранилище Windows".into())
        } else {
            Ok(())
        }
    }
}
#[cfg(not(windows))]
mod platform {
    pub fn read() -> Result<Option<String>, String> {
        Ok(None)
    }
    pub fn replace(_: &str) -> Result<(), String> {
        Err("Хранилище ключей доступно в Windows".into())
    }
}
pub use platform::read;
#[tauri::command]
pub fn ai_key(key: String) -> Result<(), String> {
    let s = key.trim();
    if s.len() > 2048
        || !s.bytes().all(|c| c.is_ascii_graphic())
        || (!key.is_empty() && s.is_empty())
    {
        return Err("Проверьте формат ключа".into());
    }
    platform::replace(s)
}
